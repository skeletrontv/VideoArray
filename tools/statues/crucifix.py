"""The flat Christ of the live sources' Crucifix (js/gencrucifix.js): the scan of the crucified Christ (statues/LICENSE.md) seen
from the front, arms brought nearly level, head lifted, the lost fingers added, as two pictures in statues/crucifix.js.

    python3 tools/statues/crucifix.py <folder of the scans>

Each 2048 or 1024 square, x -1..1 and y 2.05..-0.05 of a statue 2 high: `face` (WebP: the normal's x and y, how much light
reaches it) and `form` (PNG: how far forward it is in 16 bits, then how far it is to the outline, 0.06 each way, inside above 128).
"""
import base64, io, json, sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
sys.dont_write_bytecode = True
import numpy as np, pack, trimesh, fast_simplification
from scipy import ndimage
from PIL import Image
import embreex.mesh_construction, embreex.rtcore_scene
ARMS, HEAD_UP = 4, 30  # degrees
v,f,_=pack.read(Path(sys.argv[1]) / 'jesus/christ.glb', None); v=pack.stood(v,'-z',0)
lo,hi=v.min(0),v.max(0); v=(v-[(lo[0]+hi[0])/2,lo[1],(lo[2]+hi[2])/2])*(2/(hi[1]-lo[1]))
sv,f=fast_simplification.simplify(v.astype(np.float32),f.astype(np.int32),target_count=500000,agg=3); v=sv.astype(float)
ss=lambda a,b,x:(lambda t:t*t*(3-2*t))(np.clip((x-a)/(b-a),0,1))
def rot(p,c,a,i,j):
    q=p.copy(); d=p-c; q[:,i]=c[i]+d[:,i]*np.cos(a)-d[:,j]*np.sin(a); q[:,j]=c[j]+d[:,i]*np.sin(a)+d[:,j]*np.cos(a); return q
# head up: about the neck
c=np.array([-.03,1.55,.0]); far=np.linalg.norm((v-[-.06,1.6,.09])*[1,1,.8],axis=1); w=ss(.24,.13,far); v=rot(v,c,-w*np.radians(HEAD_UP),1,2)
# arms: the angle of each, measured, brought level but for a few degrees
for s in (-1,1):
    x=v[:,0]*s; c=np.array([.19*s,1.52,0]); hand=v[x>.7].mean(0); a=np.arctan2(hand[1]-c[1],(hand[0]-c[0])*s)
    # how far along the arm a point is, measured from the shoulder
    along=((v[:,0]-c[0])*s*np.cos(a)+(v[:,1]-c[1])*np.sin(a)); w=ss(-.02,.16,along)*(v[:,1]>1.3)
    v=rot(v,c,-s*w*(a-np.radians(ARMS)),0,1)
m=trimesh.Trimesh(v,f,process=False); n=np.asarray(m.vertex_normals); sky,thick=pack.light(v,f,n)
scene=embreex.rtcore_scene.EmbreeScene(); embreex.mesh_construction.TriangleMesh(scene,v[f].astype(np.float32))
W = H = 2048  # x -1..1, y -.05..2.05
gx,gy=np.meshgrid((np.arange(W)+.5)/W*2-1,2.05-(np.arange(H)+.5)/H*2.1); o=np.c_[gx.ravel(),gy.ravel(),np.full(W*H,2.)]
hit=scene.run(o.astype(np.float32),np.tile(np.float32([0,0,-1]),(W*H,1)),output=True)
t,u,vv=hit['primID'],hit['u'],hit['v']; ok=t>=0; T=f[t[ok]]; b=np.c_[1-u[ok]-vv[ok],u[ok],vv[ok]]
mix=lambda a:(a[T]*(b[:,:,None] if a.ndim>1 else b)).sum(1)
N=pack.unit(mix(n)); A=mix(sky); Z=mix(v)[:,2]
# the fingers the statue has lost: long ones
P=np.zeros((W*H,3)); P[ok]=N; AA=np.zeros(W*H); AA[ok]=A; ZZ=np.full(W*H,-9.); ZZ[ok]=Z; X,Y=gx.ravel(),gy.ravel()
for s_ in (-1,1):
    for (x0,y0,x1,y1,x2,y2,r) in [(.835,1.612,.9,1.622,.945,1.6,.0125),(.84,1.588,.915,1.59,.968,1.562,.0135),(.838,1.562,.908,1.556,.955,1.527,.0125),(.833,1.538,.89,1.524,.928,1.492,.0115)]:
        for (a,b_,c_,d,r0,r1) in [(x0,y0,x1,y1,r*1.05,r*.95),(x1,y1,x2,y2,r*.98,r*.55)]:
            px,py=X*s_-a,Y-b_; L=np.hypot(c_-a,d-b_); dx,dy=(c_-a)/L,(d-b_)/L; q=np.clip(px*dx+py*dy,0,L); ex,ey=px-q*dx,py-q*dy; rr=r0+(r1-r0)*q/L; e=np.hypot(ex,ey); on=e<rr; z=-.13+np.sqrt(np.maximum(0,rr**2-e**2)); on&=z>ZZ
            ZZ[on]=z[on]; P[on]=np.c_[ex[on]/rr[on]*s_,ey[on]/rr[on],np.sqrt(np.maximum(0,1-(e[on]/rr[on])**2))]; AA[on]=.72
ok=ZZ>-9; N,A,Z=P[ok],AA[ok],ZZ[ok]

ARMED = 0.06
inside = ok.reshape(H, W)
# numbers go on past the outline, so nothing dark bleeds in there
near = ndimage.distance_transform_edt(~inside, return_distances=False, return_indices=True)
def whole(values):
    out = np.zeros(W * H)
    out[ok] = values
    return out.reshape(H, W)[near[0], near[1]]
face = np.stack([whole(N[:, 0]) * .5 + .5, whole(N[:, 1]) * .5 + .5, np.clip(whole(A), 0, 1)], 2)
step = (2.1 / H, 2 / W)
far = ndimage.distance_transform_edt(inside, sampling=step) - ndimage.distance_transform_edt(~inside, sampling=step)
half = lambda a: a.reshape(H // 2, 2, W // 2, 2).mean((1, 3))
deep = np.clip((half(ndimage.gaussian_filter(whole(Z), 1)) + .4) / .8 * 65535, 0, 65535).astype(int)
out = np.clip(half(far) / ARMED * 127 + 128, 0, 255).round().astype(int)
form = np.stack([deep >> 8, deep & 255, out], 2).astype(np.uint8)
def file(picture, kind, **how):
    to = io.BytesIO()
    Image.fromarray(picture).save(to, kind, **how)
    print(kind, len(to.getvalue()))
    return base64.b64encode(to.getvalue()).decode()
data = {"face": file((face * 255).round().astype(np.uint8), "WEBP", quality=90, method=6), "form": file(form, "PNG", optimize=True)}
(Path(__file__).parents[2] / "statues/crucifix.js").write_text(
    "/* crucifix: the crucified Christ from the front, made by tools/statues/crucifix.py. Where it comes from: statues/LICENSE.md */\n"
    f"Statues.arrived('crucifix', {json.dumps(data)});\n")
