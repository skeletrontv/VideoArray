@echo off
rem VideoArray: drag a folder of clips (or clips) onto this file to make H.264 copies Chrome can play.
rem They go into a "playable" folder beside the originals. Needs ffmpeg (winget install ffmpeg).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\make-playable.ps1" %*
pause
