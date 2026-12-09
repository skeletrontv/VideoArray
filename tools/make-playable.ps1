# VideoArray: make H.264 copies of clips Chrome can't play (ProRes, DNxHR, HAP, AVC-Intra, 10-bit or 4:2:2
# H.264 and so on). Drag folders or clips onto make-playable-copies.bat, or run:
#   powershell -ExecutionPolicy Bypass -File tools\make-playable.ps1 "D:\Footage\Simone Radar"
# The copies go into a "playable" folder beside the originals, as high-quality H.264 MP4s (8-bit 4:2:0, CRF 16)
# with the first sound track as AAC. Interlaced pictures are deinterlaced, and squeezed (anamorphic) ones such as
# DVCPRO HD's 1280 x 1080 are stretched to square pixels (1920 x 1080). Clips that already play in Chrome are left alone, and copies that already
# exist are skipped, so it can be run again after adding clips. Needs ffmpeg and ffprobe: on the PATH
# (winget install ffmpeg) or in the VideoArray folder.
# Windows PowerShell 5.1: keep this file plain ASCII.
param([Parameter(ValueFromRemainingArguments = $true)][string[]]$Paths)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$Extensions = @('.mov', '.mp4', '.m4v', '.mxf', '.avi', '.mkv', '.webm', '.mts', '.m2ts')
# codec,pixel format pairs Chrome plays everywhere
$Plays = '^(h264,(yuv420p|yuvj420p)|vp8,yuv420p|vp9,yuv420p|av1,yuv420p)\s*$'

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
$Ffprobe = Find-Tool 'ffprobe'
if (-not $Ffmpeg -or -not $Ffprobe) {
  Stop-WithMessage 'ffmpeg and ffprobe were not found. Install them (winget install ffmpeg) or put ffmpeg.exe and ffprobe.exe in the VideoArray folder.'
}
if (-not $Paths -or $Paths.Count -eq 0) {
  Stop-WithMessage 'Drag a folder of clips (or clips) onto make-playable-copies.bat.'
}

# every clip to look at, with the folder its copy goes into
$Jobs = @()
foreach ($path in $Paths) {
  if (Test-Path -LiteralPath $path -PathType Container) {
    $folder = Get-Item -LiteralPath $path
    $files = Get-ChildItem -LiteralPath $folder.FullName -File | Where-Object { $Extensions -contains $_.Extension.ToLower() }
    foreach ($file in $files) { $Jobs += , @($file, (Join-Path $folder.FullName 'playable')) }
  } elseif (Test-Path -LiteralPath $path -PathType Leaf) {
    $file = Get-Item -LiteralPath $path
    $Jobs += , @($file, (Join-Path $file.DirectoryName 'playable'))
  } else {
    Write-Host "Not found: $path" -ForegroundColor Yellow
  }
}

$made = 0
$skipped = 0
$failed = 0
foreach ($job in $Jobs) {
  $file = $job[0]
  $out = $job[1]
  $info = (& $Ffprobe -v error -select_streams v:0 -show_entries 'stream=codec_name,pix_fmt' -of 'csv=p=0' $file.FullName 2>$null | Out-String).Trim()
  if (-not $info) {
    Write-Host "  no video     $($file.Name)"
    $skipped++
    continue
  }
  if ($info -match $Plays) {
    Write-Host "  plays as is  $($file.Name) ($info)"
    $skipped++
    continue
  }
  $target = Join-Path $out ($file.BaseName + '.mp4')
  if (Test-Path -LiteralPath $target) {
    Write-Host "  done before  $($file.Name)"
    $skipped++
    continue
  }
  if (-not (Test-Path -LiteralPath $out)) { New-Item -ItemType Directory -Path $out | Out-Null }
  Write-Host "  converting   $($file.Name) ($info)" -ForegroundColor Cyan
  $partial = $target + '.part.mp4'
  & $Ffmpeg -hide_banner -loglevel error -stats -y -i $file.FullName -map '0:v:0' -map '0:a:0?' `
    -vf 'bwdif=mode=send_frame:deint=interlaced,scale=trunc(iw*sar/2)*2:trunc(ih/2)*2,setsar=1' -c:v libx264 -preset medium -crf 16 -pix_fmt yuv420p `
    -color_primaries bt709 -color_trc bt709 -colorspace bt709 `
    -c:a aac -b:a 320k -movflags +faststart $partial
  if ($LASTEXITCODE -eq 0) {
    Move-Item -LiteralPath $partial -Destination $target
    $made++
  } else {
    if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial }
    Write-Host "  FAILED       $($file.Name)" -ForegroundColor Red
    $failed++
  }
}

Write-Host ''
Write-Host "Made $made copies, left $skipped alone, $failed failed."
if ($made -gt 0) { Write-Host 'Add the "playable" folder to VideoArray.' }
