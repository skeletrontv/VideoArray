# VideoArray: make proxies, small copies of clips that VideoArray plays instead of the full-size clips, so the
# preview stays smooth with many cells. Drag folders or clips onto make-proxies.bat, or run:
#   powershell -ExecutionPolicy Bypass -File tools\make-proxies.ps1 "D:\Footage\Simone Radar"
#   powershell -ExecutionPolicy Bypass -File tools\make-proxies.ps1 -Height 360 "D:\Footage\Simone Radar"
# Each clip gets a copy in a "proxies" folder beside it, with the same name: H.264 MP4, -Height pixels tall
# (240 by default; width to match, square pixels, deinterlaced), a keyframe every half second so jumping around
# is quick, and no sound. Add the clips' folder to VideoArray as usual: it pairs each clip with its proxy. Clips
# Chrome can't play (ProRes, DVCPRO HD...) then play from their proxies. Proxies that exist are skipped, so it
# can be run again after adding clips. Needs ffmpeg: on the PATH (winget install ffmpeg) or in the VideoArray
# folder.
# Windows PowerShell 5.1: keep this file plain ASCII.
[CmdletBinding(PositionalBinding = $false)]
param(
  [int]$Height = 240,
  [Parameter(Position = 0, ValueFromRemainingArguments = $true)][string[]]$Paths
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Extensions = @('.mov', '.mp4', '.m4v', '.mxf', '.avi', '.mkv', '.webm', '.mts', '.m2ts')

function Find-Tool([string]$Name) {
  foreach ($candidate in @((Join-Path $Root "$Name.exe"), (Join-Path $Root $Name))) {
    if (Test-Path -LiteralPath $candidate -PathType Leaf) { return $candidate }
  }
  $command = Get-Command $Name -ErrorAction SilentlyContinue
  if ($command) { return $command.Source }
  # winget puts its command links here; a window opened before the install doesn't have it on the PATH yet
  if ($env:LOCALAPPDATA) {
    $linked = Join-Path $env:LOCALAPPDATA "Microsoft\WinGet\Links\$Name.exe"
    if (Test-Path -LiteralPath $linked -PathType Leaf) { return $linked }
  }
  return $null
}

function Stop-WithMessage([string]$Text) {
  Write-Host $Text -ForegroundColor Red
  exit 1
}

$Ffmpeg = Find-Tool 'ffmpeg'
if (-not $Ffmpeg) {
  Stop-WithMessage 'ffmpeg was not found. Install it (winget install ffmpeg) or put ffmpeg.exe in the VideoArray folder.'
}
if (-not $Paths -or $Paths.Count -eq 0) { Stop-WithMessage 'Drag a folder of clips (or clips) onto make-proxies.bat.' }
if ($Height -lt 64 -or $Height -gt 2160) { Stop-WithMessage 'Height must be between 64 and 2160.' }

$Jobs = @()
foreach ($path in $Paths) {
  if (Test-Path -LiteralPath $path -PathType Container) {
    $folder = Get-Item -LiteralPath $path
    $files = Get-ChildItem -LiteralPath $folder.FullName -File | Where-Object { $Extensions -contains $_.Extension.ToLower() }
    foreach ($file in $files) { $Jobs += , @($file, (Join-Path $folder.FullName 'proxies')) }
  } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
    $file = Get-Item -LiteralPath $path
    $Jobs += , @($file, (Join-Path $file.DirectoryName 'proxies'))
  } else {
    Write-Host "Not found: $path" -ForegroundColor Yellow
  }
}

$filter = "bwdif=mode=send_frame:deint=interlaced,scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=-2:$($Height):flags=area,setsar=1"
$made = 0
$skipped = 0
$failed = 0
$index = 0
foreach ($job in $Jobs) {
  $index++
  $file = $job[0]
  $out = $job[1]
  $target = Join-Path $out ($file.BaseName + '.mp4')
  if (Test-Path -LiteralPath $target) {
    Write-Host "  [$index/$($Jobs.Count)] done before  $($file.Name)"
    $skipped++
    continue
  }
  if (-not (Test-Path -LiteralPath $out)) { New-Item -ItemType Directory -Path $out | Out-Null }
  Write-Host "  [$index/$($Jobs.Count)] making       $($file.Name)" -ForegroundColor Cyan
  $partial = $target + '.part.mp4'
  & $Ffmpeg -hide_banner -loglevel error -stats -y -i $file.FullName -map '0:v:0' -an -vf $filter `
    -c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -force_key_frames 'expr:gte(t,n_forced*0.5)' `
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart $partial
  if ($LASTEXITCODE -eq 0) {
    Move-Item -LiteralPath $partial -Destination $target
    $made++
  } else {
    if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial }
    Write-Host "  FAILED  $($file.Name)" -ForegroundColor Red
    $failed++
  }
}

Write-Host ''
Write-Host "Made $made proxies, $skipped there already, $failed failed."
Write-Host 'Add (or add again) the clips folder in VideoArray: each clip is paired with its proxy.'
