#!/usr/bin/env python3
"""VideoArray ffmpeg helper for Mac and Linux (Python 3, standard library only).

Started by start-ffmpeg-helper.command (Mac) or `python3 tools/ffmpeg-helper.py`. While it runs, VideoArray's
"ffmpeg helper" export sends each rendered frame here and this pipes it into ffmpeg, which writes ProRes,
FFV1, DNxHR or H.264 straight into the output folder (~/Movies/VideoArray on a Mac, ~/Videos/VideoArray
elsewhere, unless --out says otherwise). Stop it with Ctrl+C or by closing the window.

Safety: it listens on this computer only, answers only the VideoArray page (opened as a file or from
localhost), never runs a command it is sent (the page picks one of the formats below by name), and only writes
into the output folder, under a cleaned-up file name.

Same protocol as ffmpeg-helper.ps1 (Windows): keep the two in step.
  GET  /status                -> { app, version, ffmpeg, output, targets, busy, audio }
  POST /audio   (WAV bytes)   the render's sound, kept in a temporary file until the render ends -> { audio }
  POST /start   (JSON)        { width, height, fps, target, name, audio? } -> { job, file }
  POST /frame?job=ID  (bytes) one frame, width x height x 4 bytes of RGBA -> { ok }
  POST /finish?job=ID         closes ffmpeg's input, waits for it -> { ok, file }
  POST /cancel?job=ID         stops ffmpeg and deletes the unfinished file -> { ok }
Proxies (version 3), for clips Chrome can't decode: the page sends the clip, ffmpeg makes a small H.264 copy in
the temporary folder, the page fetches it back, and both temporary files are deleted. One at a time.
  POST /proxy?height=H&ext=E[&fps=R] (clip bytes) -> { job }   (version 4: fps, a lower frame rate such as 30000/1001)
  GET  /proxy?job=ID          -> { state: 'running' | 'done' | 'failed', time (seconds made so far), error? }
  GET  /proxy-file?job=ID     the proxy (MP4); its temporary files are deleted once it is sent
  POST /proxy-cancel?job=ID   stops ffmpeg and deletes its temporary files -> { ok }
"""
import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import uuid
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

VERSION = 4  # 2: sound (/audio), 3: proxies (/proxy), 4: proxies at a lower frame rate (/proxy?fps=)
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)

# formats: name -> label, file extension, ffmpeg options after the input
YUV = ('-vf scale=out_color_matrix=bt709:out_range=tv -colorspace bt709 -color_primaries bt709 '
       '-color_trc bt709 -color_range tv').split()
TARGETS = {
    'prores_hq': ('ProRes 422 HQ (.mov)', 'mov',
                  YUV + '-c:v prores_ks -profile:v 3 -vendor apl0 -pix_fmt yuv422p10le'.split()),
    'prores_4444': ('ProRes 4444 (.mov)', 'mov',
                    YUV + '-c:v prores_ks -profile:v 4 -vendor apl0 -pix_fmt yuv444p10le'.split()),
    'ffv1': ('FFV1, truly lossless (.mkv)', 'mkv', '-c:v ffv1 -level 3 -g 1 -slices 16 -slicecrc 1 -pix_fmt bgr0'.split()),
    'dnxhr_hq': ('DNxHR HQ (.mov)', 'mov', YUV + '-c:v dnxhd -profile:v dnxhr_hq -pix_fmt yuv422p'.split()),
    'h264': ('H.264 for players and devices (.mp4)', 'mp4',
             YUV + '-c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -movflags +faststart'.split()),
}
# how the sound is stored, by file type
AUDIO = {'mov': ['-c:a', 'pcm_s16le'], 'mkv': ['-c:a', 'flac'], 'mp4': ['-c:a', 'aac', '-b:a', '320k']}
MAX_AUDIO_BYTES = 2 * 1024 ** 3
# proxies: deinterlace, square pixels, then down to the height asked for (as tools/make-proxies.ps1)
PROXY_FILTER = ('bwdif=mode=send_frame:deint=interlaced,scale=trunc(iw*sar/2)*2:ih,setsar=1,'
                'scale=-2:{height}:flags=area,setsar=1')
PROXY_RATE = re.compile(r'^\d{1,6}(/\d{1,6})?$')  # a frame rate such as 25 or 30000/1001
PROXY_OPTIONS = ('-c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -force_key_frames expr:gte(t,n_forced*0.5) '
                 '-color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart').split()
ALLOWED_ORIGIN = re.compile(r'^(null|https?://(localhost|127\.0\.0\.1)(:\d+)?)$')


def find_ffmpeg():
    for candidate in (os.path.join(HERE, 'ffmpeg'), os.path.join(ROOT, 'ffmpeg')):
        if os.path.isfile(candidate) and os.access(candidate, os.X_OK):
            return candidate
    return shutil.which('ffmpeg')


def ffmpeg_version(path):
    try:
        out = subprocess.run([path, '-hide_banner', '-version'], capture_output=True, text=True, timeout=10)
        return out.stdout.splitlines()[0] if out.stdout else None
    except Exception:
        return None


class Helper:
    def __init__(self, out_dir):
        self.ffmpeg = find_ffmpeg()
        self.version = ffmpeg_version(self.ffmpeg) if self.ffmpeg else None
        if not self.version:
            self.ffmpeg = None
        self.out_dir = out_dir
        os.makedirs(out_dir, exist_ok=True)
        self.job = None  # dict: id, process, file, frame_bytes, frames, last_seen, audio
        self.audio = None  # (token, path) of the sound posted for the next render
        self.lock = threading.Lock()
        self.proxy = None  # dict: id, process, input, output, progress, last_seen
        self.proxy_lock = threading.Lock()

    def drop_audio(self, path=None):
        path = path or (self.audio and self.audio[1])
        if self.audio and self.audio[1] == path:
            self.audio = None
        if path and os.path.exists(path):
            try:
                os.remove(path)
            except OSError:
                pass

    def save_audio(self, stream, length):
        if not 44 < length <= MAX_AUDIO_BYTES:
            raise ValueError('That sound file is empty or too big.')
        head = stream.read(12)
        if head[:4] != b'RIFF' or head[8:12] != b'WAVE':
            stream.read(length - len(head))
            raise ValueError('The sound must be a WAV file.')
        self.drop_audio()
        token = uuid.uuid4().hex
        path = os.path.join(tempfile.gettempdir(), f'videoarray-{token}.wav')
        with open(path, 'wb') as out:
            out.write(head)
            remaining = length - len(head)
            while remaining:
                chunk = stream.read(min(remaining, 1 << 20))
                if not chunk:
                    raise ValueError('The sound was cut short.')
                out.write(chunk)
                remaining -= len(chunk)
        self.audio = (token, path)
        return {'audio': token}

    def stop(self, delete_file):
        job, self.job = self.job, None
        if not job:
            return
        try:
            job['process'].stdin.close()
        except Exception:
            pass
        if job['process'].poll() is None:
            job['process'].kill()
        job['process'].wait(timeout=5)
        if delete_file and os.path.exists(job['file']):
            os.remove(job['file'])
        self.drop_audio(job.get('audio'))

    def start(self, options):
        width, height, fps = int(options.get('width', 0)), int(options.get('height', 0)), float(options.get('fps', 0))
        target = str(options.get('target', ''))
        if not (16 <= width <= 8192 and 16 <= height <= 8192) or width % 2 or height % 2:
            raise ValueError(f'Unsupported size {width}x{height}')
        if not 0 < fps <= 240:
            raise ValueError(f'Unsupported frame rate {fps}')
        if target not in TARGETS:
            raise ValueError(f"Unknown format '{target}'")
        if not self.ffmpeg:
            raise ValueError("ffmpeg wasn't found. Install it (Mac: brew install ffmpeg), then restart the helper.")
        # a render the page abandoned (closed tab) is replaced; a live one is not
        if self.job:
            if time.time() - self.job['last_seen'] < 30:
                raise ValueError('Another render is still running.')
            self.stop(True)

        label, extension, options_after = TARGETS[target]
        name = re.sub(r'[^A-Za-z0-9 ._-]', '', str(options.get('name', ''))).strip(' .')[:80] or 'videoarray'
        file = os.path.join(self.out_dir, f'{name}.{extension}')
        n = 2
        while os.path.exists(file):
            file = os.path.join(self.out_dir, f'{name}-{n}.{extension}')
            n += 1
        # the sound posted to /audio, if the page names it
        audio = None
        token = options.get('audio')
        if token:
            if not self.audio or self.audio[0] != token:
                raise ValueError('The sound for this render is missing; render again.')
            audio = self.audio[1]
            self.audio = None
        sound = ['-i', audio] if audio else []
        sound_out = ['-map', '0:v', '-map', '1:a', *AUDIO[extension], '-shortest'] if audio else []
        command = [self.ffmpeg, '-hide_banner', '-loglevel', 'warning', '-stats', '-n',
                   '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', f'{width}x{height}', '-framerate', f'{fps:g}',
                   '-i', '-', *sound, *sound_out, *options_after, file]
        # frames go in on stdin; ffmpeg's progress shows in this window
        process = subprocess.Popen(command, stdin=subprocess.PIPE)
        self.job = {'id': uuid.uuid4().hex, 'process': process, 'file': file, 'audio': audio,
                    'frame_bytes': width * height * 4, 'frames': 0, 'last_seen': time.time()}
        print(f'  Rendering {label} to {file}', flush=True)
        return {'job': self.job['id'], 'file': file}

    # -- proxies --
    def drop_proxy(self):
        job, self.proxy = self.proxy, None
        if not job:
            return
        process = job.get('process')
        if process and process.poll() is None:
            process.kill()
            process.wait(timeout=5)
        for path in (job['input'], job['output'], job['progress']):
            if os.path.exists(path):
                try:
                    os.remove(path)
                except OSError:
                    pass

    def start_proxy(self, stream, length, query):
        if not self.ffmpeg:
            raise ValueError("ffmpeg wasn't found. Install it (Mac: brew install ffmpeg), then restart the helper.")
        height = int(query.get('height', ['240'])[0] or 0)
        if not 64 <= height <= 2160:
            raise ValueError(f'Unsupported proxy height {height}')
        if length <= 0:
            raise ValueError('No clip was sent.')
        extension = re.sub(r'[^A-Za-z0-9]', '', query.get('ext', [''])[0])[:5].lower() or 'mov'
        rate = query.get('fps', [''])[0]
        if rate:
            top, _, bottom = rate.partition('/')
            value = int(top) / int(bottom or 1) if PROXY_RATE.match(rate) and int(bottom or 1) else 0
            if not 1 <= value <= 240:
                raise ValueError(f'Unsupported proxy frame rate {rate}')
        with self.proxy_lock:
            # one at a time; a job the page stopped asking about is replaced
            if self.proxy and time.time() - self.proxy['last_seen'] < 30:
                raise ValueError('The helper is already making a proxy.')
            self.drop_proxy()
            folder = tempfile.gettempdir()
            if shutil.disk_usage(folder).free < length + (1 << 30):
                raise ValueError(f'Not enough free space in {folder} for a temporary copy of this clip.')
            job_id = uuid.uuid4().hex
            base = os.path.join(folder, f'videoarray-proxy-{job_id}')
            job = {'id': job_id, 'process': None, 'input': f'{base}.{extension}', 'output': f'{base}.mp4',
                   'progress': f'{base}.txt', 'last_seen': time.time()}
            self.proxy = job
        with open(job['input'], 'wb') as out:
            remaining = length
            while remaining:
                chunk = stream.read(min(remaining, 1 << 20))
                if not chunk:
                    break
                out.write(chunk)
                remaining -= len(chunk)
                job['last_seen'] = time.time()
        if remaining or self.proxy is not job:
            if self.proxy is job:
                self.drop_proxy()
            raise ValueError('The clip was cut short.')
        video_filter = PROXY_FILTER.format(height=height) + (f',fps=fps={rate}' if rate else '')
        command = [self.ffmpeg, '-hide_banner', '-loglevel', 'error', '-stats', '-nostdin', '-y', '-i', job['input'],
                   '-map', '0:v:0', '-an', '-vf', video_filter, *PROXY_OPTIONS,
                   '-progress', job['progress'], job['output']]
        print(f'  Making a {height}p proxy ({length / 1e6:.0f} MB clip{", " + rate + " fps" if rate else ""})', flush=True)
        job['process'] = subprocess.Popen(command, stdin=subprocess.DEVNULL)
        return {'job': job_id}

    def proxy_job(self, job_id):
        job = self.proxy
        if not job or job['id'] != job_id:
            raise ValueError('No such proxy (it may have been cancelled).')
        job['last_seen'] = time.time()
        return job

    def proxy_state(self, job_id):
        job = self.proxy_job(job_id)
        made = 0.0
        try:
            with open(job['progress'], 'r', errors='replace') as progress:
                times = re.findall(r'out_time_(?:us|ms)=(\d+)', progress.read())
            if times:
                made = int(times[-1]) / 1e6
        except OSError:
            pass
        code = job['process'].poll() if job['process'] else None
        if code is None:
            return {'state': 'running', 'time': made}
        if code == 0 and os.path.exists(job['output']):
            return {'state': 'done', 'time': made}
        return {'state': 'failed', 'time': made,
                'error': f'ffmpeg could not make a proxy of this clip (exit code {code}): see the helper window.'}

    def running(self, job_id):
        if not self.job or self.job['id'] != job_id:
            raise ValueError('No such render (it may have been cancelled).')
        self.job['last_seen'] = time.time()
        return self.job


def make_handler(helper):
    class Handler(BaseHTTPRequestHandler):
        protocol_version = 'HTTP/1.1'  # keep the connection open between frames

        def log_message(self, *args):
            pass  # keep the window for ffmpeg's progress

        def origin(self):
            return self.headers.get('Origin')

        def send(self, status, body=None):
            data = json.dumps(body).encode() if body is not None else b''
            if status >= 400:
                self.close_connection = True  # a refused request may have left its body unread
            self.send_response(status)
            origin = self.origin()
            if origin and ALLOWED_ORIGIN.match(origin):
                self.send_header('Access-Control-Allow-Origin', origin)
            self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
            self.send_header('Access-Control-Allow-Headers', 'Content-Type')
            self.send_header('Access-Control-Allow-Private-Network', 'true')
            self.send_header('Access-Control-Max-Age', '600')  # the browser asks permission once, not per frame
            self.send_header('Cache-Control', 'no-store')
            if body is not None:
                self.send_header('Content-Type', 'application/json')
            self.send_header('Content-Length', str(len(data)))
            self.end_headers()
            self.wfile.write(data)

        def allowed(self):
            origin = self.origin()
            if origin and not ALLOWED_ORIGIN.match(origin):
                self.send(403, {'error': 'This helper only answers the VideoArray page.'})
                return False
            return True

        def body(self):
            length = int(self.headers.get('Content-Length') or 0)
            return self.rfile.read(length) if length else b''

        def do_OPTIONS(self):
            if self.allowed():
                self.send(204)

        def do_GET(self):
            if not self.allowed():
                return
            url = urlparse(self.path)
            job_id = parse_qs(url.query).get('job', [''])[0]
            try:
                if url.path == '/status':
                    self.send(200, {'app': 'videoarray-ffmpeg-helper', 'version': VERSION, 'ffmpeg': helper.version,
                                    'output': helper.out_dir, 'targets': {k: v[0] for k, v in TARGETS.items()},
                                    'busy': bool(helper.job), 'audio': True, 'proxies': True})
                elif url.path == '/proxy':
                    self.send(200, helper.proxy_state(job_id))
                elif url.path == '/proxy-file':
                    job = helper.proxy_job(job_id)
                    if helper.proxy_state(job_id)['state'] != 'done':
                        raise ValueError('That proxy is not finished.')
                    self.send_file(job['output'])
                    with helper.proxy_lock:
                        if helper.proxy is job:
                            helper.drop_proxy()
                    print('  Proxy done.', flush=True)
                else:
                    self.send(404, {'error': 'Not found'})
            except Exception as error:
                self.send(400, {'error': str(error)})

        def send_file(self, path):
            size = os.path.getsize(path)
            self.send_response(200)
            self.send_header('Access-Control-Allow-Origin', self.origin() or 'null')
            self.send_header('Cache-Control', 'no-store')
            self.send_header('Content-Type', 'video/mp4')
            self.send_header('Content-Length', str(size))
            self.end_headers()
            with open(path, 'rb') as source:
                shutil.copyfileobj(source, self.wfile, 1 << 20)

        def do_POST(self):
            if not self.allowed():
                return
            url = urlparse(self.path)
            query = parse_qs(url.query)
            if url.path in ('/proxy', '/proxy-cancel'):  # proxies don't hold up a render
                try:
                    if url.path == '/proxy':
                        length = int(self.headers.get('Content-Length') or 0)
                        self.send(200, helper.start_proxy(self.rfile, length, query))
                    else:
                        with helper.proxy_lock:
                            if helper.proxy and helper.proxy['id'] == query.get('job', [''])[0]:
                                helper.drop_proxy()
                                print('  Proxy cancelled.', flush=True)
                        self.send(200, {'ok': True})
                except Exception as error:
                    self.send(400, {'error': str(error)})
                return
            with helper.lock:  # one request at a time touches the render
                self.post()

        def post(self):
            url = urlparse(self.path)
            job_id = parse_qs(url.query).get('job', [''])[0]
            try:
                if url.path == '/audio':
                    self.send(200, helper.save_audio(self.rfile, int(self.headers.get('Content-Length') or 0)))
                elif url.path == '/start':
                    self.send(200, helper.start(json.loads(self.body() or b'{}')))
                elif url.path == '/frame':
                    job = helper.running(job_id)
                    length = int(self.headers.get('Content-Length') or 0)
                    if length != job['frame_bytes']:
                        self.body()
                        raise ValueError(f"A frame must be {job['frame_bytes']} bytes, got {length}")
                    try:
                        remaining = length
                        while remaining:
                            chunk = self.rfile.read(min(remaining, 1 << 20))
                            if not chunk:
                                raise ValueError('The frame was cut short.')
                            job['process'].stdin.write(chunk)
                            remaining -= len(chunk)
                        job['process'].stdin.flush()
                    except (BrokenPipeError, OSError):
                        code = job['process'].poll()
                        helper.stop(True)
                        raise ValueError(f'ffmpeg stopped (exit code {code}): see the helper window for its message.')
                    job['frames'] += 1
                    self.send(200, {'ok': True})
                elif url.path == '/finish':
                    job = helper.running(job_id)
                    helper.job = None
                    job['process'].stdin.close()
                    code = job['process'].wait()
                    helper.drop_audio(job.get('audio'))
                    if code != 0:
                        if os.path.exists(job['file']):
                            os.remove(job['file'])
                        raise ValueError(f'ffmpeg failed (exit code {code}): see the helper window for its message.')
                    print(f"  Done: {job['frames']} frames, saved {job['file']}", flush=True)
                    self.send(200, {'ok': True, 'file': job['file']})
                elif url.path == '/cancel':
                    if helper.job and helper.job['id'] == job_id:
                        helper.stop(True)
                        print('  Cancelled.', flush=True)
                    self.send(200, {'ok': True})
                else:
                    self.send(404, {'error': 'Not found'})
            except Exception as error:  # every failure goes back to the page as a message
                self.send(400, {'error': str(error)})

    return Handler


def main():
    parser = argparse.ArgumentParser(description='VideoArray ffmpeg helper')
    parser.add_argument('--port', type=int, default=47800)
    default_out = os.path.join(os.path.expanduser('~'), 'Movies' if sys.platform == 'darwin' else 'Videos', 'VideoArray')
    parser.add_argument('--out', default=default_out, help='folder the renders are saved in')
    args = parser.parse_args()

    helper = Helper(os.path.abspath(args.out))
    try:
        # a thread per connection: the browser keeps connections open, and may open more than one
        server = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(helper))
        server.daemon_threads = True
    except OSError:
        print(f'\n  Port {args.port} is already in use: the helper is probably already running in another window.\n')
        sys.exit(1)
    print(f'\n  VideoArray ffmpeg helper is running at http://localhost:{args.port}/')
    print(f'  ffmpeg: {helper.ffmpeg}' if helper.ffmpeg else
          '  ffmpeg was NOT found. Install it (Mac: brew install ffmpeg), then start the helper again.')
    print(f'  Renders are saved in: {helper.out_dir}')
    print('  Keep this window open while rendering. Ctrl+C or closing the window stops the helper.\n', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        helper.stop(True)
        helper.drop_proxy()


if __name__ == '__main__':
    main()
