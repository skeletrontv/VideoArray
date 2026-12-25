"""Packs scans of statues for the live sources' Statues style: statues/<id>.js, read by js/statues.js.

    pip install numpy scipy pillow trimesh embreex fast_simplification meshoptimizer assimp_py
    python3 tools/statues/pack.py <folder of the scans> [id ...]

Each statue is stood up, made 2 high (its feet at 0, y up, facing +z) and brought down to LEVELS' numbers of triangles.
A point has its place, its normal (the detailed scan's, so a coarse one is still lit finely), how much light reaches it
and how thick the stone is behind it. Numbers are quantised, stored as the difference to the one before, byte planes apart,
deflated and written as base64: a <script> works from file://, where fetch doesn't.

Where the scans come from: statues/LICENSE.md.
"""
import base64, json, sys, zlib
from pathlib import Path
import numpy as np
import trimesh
import fast_simplification
import meshoptimizer
from PIL import Image
from scipy.spatial import cKDTree
import embreex.mesh_construction
import embreex.rtcore_scene

LEVELS = [1500, 4000, 10000, 32000, 100000]
MORE = {"pieta": [6000, 14000, 32000, 60000, 100000]}  # two people: with fewer they have no faces
STEPS = 16380  # places are kept to a 16380th of the statue's longest side
RAYS = 96
LEANS = 5.8  # degrees the crucified Christ was scanned askew
# id: (file in the folder, which way is up, degrees to turn it to the front, its normal map)
STATUES = {
    "mary": ("Penelope/Penelope.fbx", "y", 0, "Penelope/Penelope_normals.png"),
    "shepherd": ("SphepherdBoy/ShepherdBoy.fbx", "y", 0, "SphepherdBoy/ShepherdBoy_normals.png"),
    "eve": ("BootlegEve/BootlegEve.fbx", "y", 0, "BootlegEve/BootlegEve_normals.png"),
    "satan": ("Pan.stl", "y", 180, None),
    "altar": ("Anna_te_Drieen_FINAL.stl", "z", 0, None),
    "christ": ("jesus/christ.glb", "-z", 0, None),
    "pieta": ("jesus/pieta.glb", "y", 0, None),
}


def unit(v):
    return v / (np.linalg.norm(v, axis=1, keepdims=True) + 1e-12)


def read(path, normals):
    """-> places, triangles, normals: a light model with a normal map is cut finer and gets the map's normals"""
    if path.suffix != ".fbx":
        mesh = trimesh.load(path, force="mesh", process=False)
        v = np.asarray(mesh.vertices, float)
        v = (v - v.min(0)) / np.ptp(v, axis=0).max()
        mesh = trimesh.Trimesh(v, mesh.faces, process=False)
        mesh.merge_vertices(digits_vertex=6)
        if mesh.volume < 0:
            mesh.invert()
        return np.asarray(mesh.vertices), np.asarray(mesh.faces), None
    import assimp_py as assimp

    scene = assimp.import_file(str(path), assimp.Process_Triangulate | assimp.Process_JoinIdenticalVertices)
    (mesh,) = scene.meshes
    v = np.asarray(mesh.vertices, float).reshape(-1, 3)
    n = unit(np.asarray(mesh.normals, float).reshape(-1, 3))
    uv = np.asarray(mesh.texcoords[0], float).reshape(len(v), -1)[:, :2]
    f = np.asarray(mesh.indices).reshape(-1, 3)
    v = (v - v.min(0)) / np.ptp(v, axis=0).max()
    # every edge halved, the new points lifted onto the curve the normals describe
    edges = np.sort(np.vstack([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), axis=1)
    pairs, at = np.unique(edges, axis=0, return_inverse=True)
    a, b = pairs.T
    middle = (v[a] + v[b]) / 2
    lift = lambda i: middle - np.sum((middle - v[i]) * n[i], axis=1, keepdims=True) * n[i]
    middle = 0.4 * middle + 0.3 * (lift(a) + lift(b))
    ab, bc, ca = (at.reshape(3, -1) + len(v))
    v = np.vstack([v, middle])
    n = unit(np.vstack([n, n[a] + n[b]]))
    uv = np.vstack([uv, (uv[a] + uv[b]) / 2])
    f = np.vstack([np.c_[f[:, 0], ab, ca], np.c_[ab, f[:, 1], bc], np.c_[ca, bc, f[:, 2]], np.c_[ab, bc, ca]])
    # the map's normals, from along the texture into space
    e1, e2 = v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]
    d1, d2 = uv[f[:, 1]] - uv[f[:, 0]], uv[f[:, 2]] - uv[f[:, 0]]
    det = d1[:, 0] * d2[:, 1] - d2[:, 0] * d1[:, 1]
    r = np.sign(det)[:, None]
    along, up = np.zeros_like(v), np.zeros_like(v)
    for k in range(3):
        np.add.at(along, f[:, k], (e1 * d2[:, 1:] - e2 * d1[:, 1:]) * r)
        np.add.at(up, f[:, k], (e2 * d1[:, :1] - e1 * d2[:, :1]) * r)
    along = unit(along - n * np.sum(along * n, axis=1, keepdims=True))
    side = np.cross(n, along) * np.where(np.sum(np.cross(n, along) * up, axis=1, keepdims=True) < 0, -1, 1)
    image = Image.open(normals).convert("RGB")
    image = np.asarray(image.resize([s // 2 for s in image.size], Image.BOX), float) / 127.5 - 1
    h, w, _ = image.shape
    x = np.clip((uv[:, 0] % 1 * w).astype(int), 0, w - 1)
    y = np.clip(((1 - uv[:, 1] % 1) * h).astype(int), 0, h - 1)
    m = image[y, x]
    n = unit(along * m[:, :1] + side * m[:, 1:2] + n * np.maximum(m[:, 2:], 0.2))
    return v, f, n


def stood(v, up, turn):
    if up == "z":
        v = np.c_[v[:, 0], v[:, 2], -v[:, 1]]
    if up == "-z":
        t = np.radians(LEANS)  # (his arms level)
        x, y = v[:, 0], -v[:, 2]
        v = np.c_[x * np.cos(t) + y * np.sin(t), y * np.cos(t) - x * np.sin(t), v[:, 1]]
    a = np.radians(turn)
    return np.c_[v[:, 0] * np.cos(a) + v[:, 2] * np.sin(a), v[:, 1], v[:, 2] * np.cos(a) - v[:, 0] * np.sin(a)]


def light(v, f, n):
    """-> how much of the sky each point sees, how thick the stone behind it is (up to 0.6)"""
    scene = embreex.rtcore_scene.EmbreeScene()
    embreex.mesh_construction.TriangleMesh(scene, v[f].astype(np.float32))
    ask = lambda o, d: scene.run(o.astype(np.float32), d.astype(np.float32), query="DISTANCE")
    rng = np.random.default_rng(1)
    along = unit(np.cross(n, np.where(np.abs(n[:, :1]) < 0.8, [[1, 0, 0]], [[0, 1, 0]])))
    side = np.cross(n, along)
    sky, thick = np.zeros(len(v)), np.zeros(len(v))
    for i in range(RAYS):
        z = (i + 0.5) / RAYS
        a = i * 2.39996 + rng.random(len(v)) * 6.2832
        d = np.sqrt(z) * (along * np.cos(a)[:, None] + side * np.sin(a)[:, None]) + n * np.sqrt(1 - z)
        sky += np.minimum(ask(v + n * 0.005, d) / 0.9, 1) ** 0.5
        if i % 4 == 0:
            thick += np.minimum(ask(v - n * 0.005, -d), 0.6)
    return sky / RAYS, thick / (RAYS / 4) / 0.6


def packed(values):
    """whole numbers -> their differences, zigzag, low bytes then high bytes"""
    d = np.diff(np.asarray(values, np.int64), prepend=0)
    d = np.where(d < 0, -2 * d - 1, 2 * d).astype("<u4")
    assert d.max() < 65536 * 2
    planes = d.view(np.uint8).reshape(-1, 4)
    return b"".join(planes[:, k].tobytes() for k in range(3))


def around(n):
    """a normal as a place on a square (octahedron), 10 bits each way"""
    p = n[:, :2] / np.abs(n).sum(1, keepdims=True)
    fold = (1 - np.abs(p[:, ::-1])) * np.where(p >= 0, 1, -1)
    p = np.where(n[:, 2:] < 0, fold, p)
    return np.rint((p * 0.5 + 0.5) * 1023).astype(int)


def main():
    folder = Path(sys.argv[1])
    out = Path(__file__).resolve().parents[2] / "statues"
    out.mkdir(exist_ok=True)
    for name in sys.argv[2:] or STATUES:
        path, up, turn, normals = STATUES[name]
        v, f, n = read(folder / path, normals and folder / normals)
        v = stood(v, up, turn)
        lo, hi = v.min(0), v.max(0)
        v = (v - [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2]) * (2 / (hi[1] - lo[1]))
        if n is not None:
            n = stood(n, up, turn)
        solid = trimesh.Trimesh(v, f, process=False)
        if n is None:
            if len(f) > 600000:  # (more than any normal needs)
                sv, sf = fast_simplification.simplify(v.astype(np.float32), f.astype(np.int32), target_count=600000, agg=3)
                solid = trimesh.Trimesh(sv, sf, process=False)
            v, f, n = np.asarray(solid.vertices), np.asarray(solid.faces), np.asarray(solid.vertex_normals)
        merged = trimesh.Trimesh(v, f, process=False)
        merged.merge_vertices(merge_tex=True, merge_norm=True, digits_vertex=5)
        mv, mf = np.asarray(merged.vertices), np.asarray(merged.faces)
        parts = trimesh.graph.connected_component_labels(merged.face_adjacency, node_count=len(mf))
        mf = mf[np.bincount(parts)[parts] > 0.004 * len(mf)]  # (crumbs floating beside a scan)
        sky, thick = light(v, f, n)
        tree = cKDTree(v)
        lowest, size = mv.min(0), np.ptp(mv, axis=0).max()
        levels, data = [], b""
        for count in MORE.get(name, LEVELS):
            lv, lf = mv, mf
            if len(mf) > count:
                lv, lf = fast_simplification.simplify(mv.astype(np.float32), mf.astype(np.int32), target_count=count, agg=7 if name in MORE else 4)
            q = np.clip(np.rint((lv - lowest) / size * STEPS), 0, 65535).astype(int)
            # the order a graphics card likes, then the points in the order they are first asked for
            lf = lf[(lf[:, 0] != lf[:, 1]) & (lf[:, 1] != lf[:, 2]) & (lf[:, 0] != lf[:, 2])].astype(np.uint32)
            index = np.zeros(lf.size, np.uint32)
            meshoptimizer.optimize_vertex_cache(index, lf.ravel(), lf.size, len(lv))
            used, first, back = np.unique(index, return_index=True, return_inverse=True)
            order = np.argsort(first)
            rank = np.empty(len(used), int)
            rank[order] = np.arange(len(used))
            index, points = rank[back], used[order]
            q, near = q[points], tree.query(lv[points], k=3)[1]
            normal = unit(n[near].sum(1))
            assert len(points) < 65536
            # an index as how far below the highest so far it is
            high = np.maximum.accumulate(np.r_[-1, index])[:-1]
            below = high + 1 - index
            streams = [below, *[c for c in q.T], *around(normal).T]
            body = b""
            for i, stream in enumerate(streams):
                if i == 0:
                    body += (stream & 255).astype(np.uint8).tobytes() + (stream >> 8).astype(np.uint8).tobytes()
                else:
                    body += packed(stream)
            for part in (sky, thick):
                body += np.rint(np.clip(part[near].mean(1), 0, 1) * 255).astype(np.uint8).tobytes()
            levels.append([len(points), len(index) // 3])
            data += body
        text = base64.b64encode(zlib.compress(data, 9)).decode()
        head = {
            "levels": levels,
            "from": [round(float(x), 5) for x in lowest],
            "size": round(float(size), 5),
            "steps": STEPS,
            "data": text,
        }
        (out / f"{name}.js").write_text(
            f"/* {name}: a scanned statue, packed by tools/statues/pack.py. Where it comes from: statues/LICENSE.md */\n"
            f"Statues.arrived('{name}', {json.dumps(head)});\n"
        )
        print(name, levels, f"{len(text) / 1e6:.2f} MB", np.ptp(mv, axis=0).round(2), flush=True)


if __name__ == "__main__":
    main()
