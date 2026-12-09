@echo off
rem VideoArray: drag a folder of clips (or clips) onto this file to make 240p proxies for a smooth preview.
rem They go into a "proxies" folder inside it. Needs ffmpeg (winget install ffmpeg).
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\make-proxies.ps1" %*
pause
