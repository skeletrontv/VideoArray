@echo off
rem Opens VideoArray for a show and keeps it going: if Chrome crashes or hangs, show-keeper.ps1 starts it again and the
rem show goes on where it was. Leave the black window open; close Chrome to end.
rem Normally Chrome turns the graphics card off for good after three graphics crashes in a few minutes, and every
rem live source stays black until Chrome is restarted. Started like this it comes back after each one.
rem The window has a profile of its own, so open the show's save once from File.
setlocal
set "APP=%~dp0..\index.html"
if not exist "%APP%" set "APP=%~dp0index.html"
if not exist "%APP%" (
  echo index.html is not here: keep this file in the VideoArray folder.
  pause
  exit /b 1
)
for %%I in ("%APP%") do set "APP=%%~fI"
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LocalAppData%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" (
  echo Chrome was not found.
  pause
  exit /b 1
)
if exist "%~dp0show-keeper.ps1" (
  title VideoArray show: leave this window open
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0show-keeper.ps1" -App "%APP%" -Chrome "%CHROME%"
  if not errorlevel 1 exit /b 0
  echo The keeper could not run: opening Chrome without it.
)
start "" "%CHROME%" --user-data-dir="%LocalAppData%\VideoArrayShow" --no-first-run --disable-gpu-process-crash-limit "%APP%"
