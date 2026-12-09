#!/bin/sh
# VideoArray (Mac): double-click to start the ffmpeg helper used by the "Straight to ffmpeg" export.
# Keep the window that opens; close it to stop the helper. Linux: run this file, or python3 tools/ffmpeg-helper.py
cd "$(dirname "$0")"
exec python3 tools/ffmpeg-helper.py "$@"
