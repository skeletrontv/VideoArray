@echo off
rem Opens VideoArray in a Chrome window that never gives up on the graphics card.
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
start "" "%CHROME%" --user-data-dir="%LocalAppData%\VideoArrayShow" --no-first-run --disable-gpu-process-crash-limit "%APP%"
