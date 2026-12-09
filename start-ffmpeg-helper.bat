@echo off
rem VideoArray: double-click to start the ffmpeg helper used by the "Straight to ffmpeg" export.
rem Keep the window that opens; close it to stop the helper.
title VideoArray ffmpeg helper
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\ffmpeg-helper.ps1" %*
if errorlevel 1 pause
