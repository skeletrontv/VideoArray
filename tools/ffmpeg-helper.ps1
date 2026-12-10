# VideoArray ffmpeg helper for Windows (no installs needed beyond ffmpeg: uses the PowerShell built into Windows).
# Started by start-ffmpeg-helper.bat. While it runs, VideoArray's "ffmpeg helper" export sends each rendered
# frame here and this pipes it into ffmpeg, which writes ProRes, FFV1, DNxHR or H.264 straight into the output
# folder (Videos\VideoArray unless -OutDir says otherwise). Close the window to stop it.
#
# Safety: it listens on this computer only (localhost), answers only the VideoArray page (opened as a file or
# from localhost), never runs a command it is sent (the page picks one of the formats below by name), and only
# writes into the output folder, under a cleaned-up file name.
#
# The same protocol is implemented by ffmpeg-helper.py (Mac, Linux): keep the two in step.
#   GET  /status                -> { app, version, ffmpeg, output, targets, busy, audio }
#   POST /audio   (WAV bytes)   the render's sound, kept in a temporary file until the render ends -> { audio }
#   POST /start   (JSON)        { width, height, fps, target, name, audio? } -> { job, file }
#   POST /frame?job=ID  (bytes) one frame, width x height x 4 bytes of RGBA -> { ok }
#   POST /finish?job=ID         closes ffmpeg's input, waits for it -> { ok, file }
#   POST /cancel?job=ID         stops ffmpeg and deletes the unfinished file -> { ok }
# Proxies (version 3), for clips Chrome can't decode: the page sends the clip, ffmpeg makes a small H.264 copy in
# the temporary folder, the page fetches it back, and both temporary files are deleted. One at a time.
#   POST /proxy?height=H&ext=E[&fps=R] (clip bytes) -> { job }   (version 4: fps, a lower frame rate such as 30000/1001)
#   GET  /proxy?job=ID          -> { state: 'running' | 'done' | 'failed', time (seconds made so far), error? }
#   GET  /proxy-file?job=ID     the proxy (MP4); its temporary files are deleted once it is sent
#   POST /proxy-cancel?job=ID   stops ffmpeg and deletes its temporary files -> { ok }
# Written for Windows PowerShell 5.1 and later.
param(
  [int]$Port = 47800,
  [string]$OutDir = ''
)

$ErrorActionPreference = 'Stop'
$Version = 4 # 2: sound (/audio), 3: proxies (/proxy), 4: proxies at a lower frame rate (/proxy?fps=)
$Root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path

# -- formats: name -> label, file extension, ffmpeg options after the input --
$Yuv = '-vf scale=out_color_matrix=bt709:out_range=tv -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv'
$Targets = [ordered]@{
  'prores_hq'   = @('ProRes 422 HQ (.mov)', 'mov', "$Yuv -c:v prores_ks -profile:v 3 -vendor apl0 -pix_fmt yuv422p10le")
  'prores_4444' = @('ProRes 4444 (.mov)', 'mov', "$Yuv -c:v prores_ks -profile:v 4 -vendor apl0 -pix_fmt yuv444p10le")
  'ffv1'        = @('FFV1, truly lossless (.mkv)', 'mkv', '-c:v ffv1 -level 3 -g 1 -slices 16 -slicecrc 1 -pix_fmt bgr0')
  'dnxhr_hq'    = @('DNxHR HQ (.mov)', 'mov', "$Yuv -c:v dnxhd -profile:v dnxhr_hq -pix_fmt yuv422p")
  'h264'        = @('H.264 for players and devices (.mp4)', 'mp4', "$Yuv -c:v libx264 -preset slow -crf 14 -pix_fmt yuv420p -movflags +faststart")
}

# -- how the sound is stored, by file type --
$AudioCodecs = @{ 'mov' = '-c:a pcm_s16le'; 'mkv' = '-c:a flac'; 'mp4' = '-c:a aac -b:a 320k' }
$MaxAudioBytes = [long]2 * 1024 * 1024 * 1024

# -- proxies: deinterlace, square pixels, then down to the height asked for (as make-proxies.ps1) --
$ProxyFilter = 'bwdif=mode=send_frame:deint=interlaced,scale=trunc(iw*sar/2)*2:ih,setsar=1,scale=-2:{0}:flags=area,setsar=1'
$ProxyOptions = '-c:v libx264 -preset fast -crf 20 -pix_fmt yuv420p -force_key_frames "expr:gte(t,n_forced*0.5)" -color_primaries bt709 -color_trc bt709 -colorspace bt709 -movflags +faststart'

# -- find ffmpeg: next to this script, in the VideoArray folder, or on the PATH --
function Find-Ffmpeg {
  foreach ($candidate in @((Join-Path $PSScriptRoot 'ffmpeg.exe'), (Join-Path $Root 'ffmpeg.exe'))) {
    if (Test-Path $candidate) { return $candidate }
  }
  $command = Get-Command ffmpeg -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($command) { return $command.Source }
  return $null
}
$Ffmpeg = Find-Ffmpeg
$FfmpegVersion = $null
if ($Ffmpeg) {
  try { $FfmpegVersion = ((& $Ffmpeg -hide_banner -version 2>$null) | Select-Object -First 1) } catch { $Ffmpeg = $null }
}

if (-not $OutDir) {
  $videos = [Environment]::GetFolderPath('MyVideos')
  if (-not $videos) { $videos = Join-Path $HOME 'Videos' }
  $OutDir = Join-Path $videos 'VideoArray'
}
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$OutDir = (Resolve-Path $OutDir).Path

# -- the render in progress (one at a time) --
$Job = $null # @{ id; process; stdin; file; frameBytes; frames; lastSeen; audio }
$Audio = $null # @{ token; path }: the sound posted for the next render

function Remove-Audio([string]$path) {
  if (-not $path -and $script:Audio) { $path = $script:Audio.path }
  if ($script:Audio -and $script:Audio.path -eq $path) { $script:Audio = $null }
  if ($path -and (Test-Path -LiteralPath $path)) { try { Remove-Item -LiteralPath $path -Force } catch {} }
}

function Save-Audio($request) {
  $length = $request.ContentLength64
  if ($length -le 44 -or $length -gt $MaxAudioBytes) { throw 'That sound file is empty or too big.' }
  $head = New-Object byte[] 12
  $read = 0
  while ($read -lt 12) {
    $n = $request.InputStream.Read($head, $read, 12 - $read)
    if ($n -le 0) { throw 'The sound was cut short.' }
    $read += $n
  }
  if ([Text.Encoding]::ASCII.GetString($head, 0, 4) -ne 'RIFF' -or [Text.Encoding]::ASCII.GetString($head, 8, 4) -ne 'WAVE') {
    throw 'The sound must be a WAV file.'
  }
  Remove-Audio $null
  $token = [guid]::NewGuid().ToString('N')
  $path = Join-Path ([IO.Path]::GetTempPath()) "videoarray-$token.wav"
  $file = [IO.File]::Create($path)
  try {
    $file.Write($head, 0, 12)
    $request.InputStream.CopyTo($file)
  } finally {
    $file.Close()
  }
  if ((Get-Item -LiteralPath $path).Length -ne $length) {
    Remove-Item -LiteralPath $path -Force
    throw 'The sound was cut short.'
  }
  $script:Audio = @{ token = $token; path = $path }
  return @{ audio = $token }
}

function Stop-Render([bool]$deleteFile) {
  if (-not $script:Job) { return }
  try { $script:Job.stdin.Close() } catch {}
  try { if (-not $script:Job.process.HasExited) { $script:Job.process.Kill() } } catch {}
  try { $script:Job.process.WaitForExit(5000) | Out-Null } catch {}
  if ($deleteFile -and (Test-Path -LiteralPath $script:Job.file)) { Remove-Item -LiteralPath $script:Job.file -Force }
  if ($script:Job.audio) { Remove-Audio $script:Job.audio }
  $script:Job = $null
}

# -- the proxy in progress (one at a time) --
$Proxy = $null # @{ id; process; input; output; progress; lastSeen }

function Remove-Proxy {
  $job = $script:Proxy
  $script:Proxy = $null
  if (-not $job) { return }
  if ($job.process) {
    try { if (-not $job.process.HasExited) { $job.process.Kill() } } catch {}
    try { $job.process.WaitForExit(5000) | Out-Null } catch {}
  }
  foreach ($path in @($job.input, $job.output, $job.progress)) {
    if ($path -and (Test-Path -LiteralPath $path)) { try { Remove-Item -LiteralPath $path -Force } catch {} }
  }
}

function Start-Proxy($request) {
  if (-not $Ffmpeg) { throw "ffmpeg wasn't found. Install it (winget install ffmpeg) or put ffmpeg.exe in the VideoArray folder, then restart the helper." }
  $height = 0
  [int]::TryParse([string]$request.QueryString['height'], [ref]$height) | Out-Null
  if ($height -lt 64 -or $height -gt 2160) { throw "Unsupported proxy height $height" }
  $length = $request.ContentLength64
  if ($length -le 0) { throw 'No clip was sent.' }
  $extension = ([string]$request.QueryString['ext']) -replace '[^A-Za-z0-9]', ''
  if ($extension.Length -gt 5) { $extension = $extension.Substring(0, 5) }
  if (-not $extension) { $extension = 'mov' }
  $rate = [string]$request.QueryString['fps']
  if ($rate) {
    if ($rate -notmatch '^(\d{1,6})(/(\d{1,6}))?$') { throw "Unsupported proxy frame rate $rate" }
    $over = 1.0
    if ($Matches[3]) { $over = [double]$Matches[3] }
    if ($over -eq 0 -or ([double]$Matches[1] / $over) -lt 1 -or ([double]$Matches[1] / $over) -gt 240) { throw "Unsupported proxy frame rate $rate" }
  }
  # one at a time; a job the page stopped asking about is replaced
  if ($script:Proxy -and ((Get-Date) - $script:Proxy.lastSeen).TotalSeconds -lt 30) { throw 'The helper is already making a proxy.' }
  Remove-Proxy
  $folder = [IO.Path]::GetTempPath()
  $drive = New-Object System.IO.DriveInfo([IO.Path]::GetPathRoot($folder))
  if ($drive.AvailableFreeSpace -lt ($length + [long]1073741824)) { throw "Not enough free space in $folder for a temporary copy of this clip." }
  $id = [guid]::NewGuid().ToString('N')
  $base = Join-Path $folder "videoarray-proxy-$id"
  $job = @{ id = $id; process = $null; input = "$base.$($extension.ToLower())"; output = "$base.mp4"; progress = "$base.txt"; lastSeen = Get-Date }
  $script:Proxy = $job
  $file = [IO.File]::Create($job.input)
  try {
    $request.InputStream.CopyTo($file, 1048576)
  } finally {
    $file.Close()
  }
  if ((Get-Item -LiteralPath $job.input).Length -ne $length) {
    Remove-Proxy
    throw 'The clip was cut short.'
  }
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $Ffmpeg
  $filter = $ProxyFilter -f $height
  if ($rate) { $filter = "$filter,fps=fps=$rate" }
  $info.Arguments = "-hide_banner -loglevel error -stats -nostdin -y -i `"$($job.input)`" -map 0:v:0 -an -vf `"$filter`" $ProxyOptions -progress `"$($job.progress)`" `"$($job.output)`""
  $info.UseShellExecute = $false # ffmpeg's progress shows in this window
  $job.process = [System.Diagnostics.Process]::Start($info)
  $job.lastSeen = Get-Date
  $rateNote = ''
  if ($rate) { $rateNote = ", $rate fps" }
  Write-Host ("  Making a {0}p proxy ({1:N0} MB clip{2})" -f $height, ($length / 1000000), $rateNote)
  return @{ job = $id }
}

function Get-ProxyJob($request) {
  $id = [string]$request.QueryString['job']
  if (-not $script:Proxy -or $script:Proxy.id -ne $id) { throw 'No such proxy (it may have been cancelled).' }
  $script:Proxy.lastSeen = Get-Date
  return $script:Proxy
}

function Get-ProxyState($job) {
  $made = 0.0
  if (Test-Path -LiteralPath $job.progress) {
    try {
      $stream = [IO.File]::Open($job.progress, 'Open', 'Read', 'ReadWrite')
      $reader = New-Object System.IO.StreamReader($stream)
      $text = $reader.ReadToEnd()
      $reader.Close()
      $found = [regex]::Matches($text, 'out_time_(?:us|ms)=(\d+)')
      if ($found.Count -gt 0) { $made = [double]$found[$found.Count - 1].Groups[1].Value / 1000000 }
    } catch {}
  }
  if (-not $job.process.HasExited) { return @{ state = 'running'; time = $made } }
  if ($job.process.ExitCode -eq 0 -and (Test-Path -LiteralPath $job.output)) { return @{ state = 'done'; time = $made } }
  return @{ state = 'failed'; time = $made; error = "ffmpeg could not make a proxy of this clip (exit code $($job.process.ExitCode)): see the helper window." }
}

function Send-File($response, [string]$path, [string]$origin) {
  $response.StatusCode = 200
  if ($origin) { $response.Headers['Access-Control-Allow-Origin'] = $origin }
  $response.Headers['Cache-Control'] = 'no-store'
  $response.ContentType = 'video/mp4'
  $source = [IO.File]::OpenRead($path)
  try {
    $response.ContentLength64 = $source.Length
    $source.CopyTo($response.OutputStream, 1048576)
  } finally {
    $source.Close()
  }
  $response.Close()
}

function Clean-Name([string]$name) {
  $clean = ($name -replace '[^A-Za-z0-9 ._-]', '').Trim(' ', '.')
  if (-not $clean) { $clean = 'videoarray' }
  if ($clean.Length -gt 80) { $clean = $clean.Substring(0, 80) }
  return $clean
}

function Unique-File([string]$name, [string]$extension) {
  $file = Join-Path $OutDir "$name.$extension"
  $n = 2
  while (Test-Path -LiteralPath $file) {
    $file = Join-Path $OutDir "$name-$n.$extension"
    $n++
  }
  return $file
}

function Start-Render($options) {
  $width = [int]$options.width
  $height = [int]$options.height
  $fps = [double]$options.fps
  $target = [string]$options.target
  if ($width -lt 16 -or $width -gt 8192 -or $height -lt 16 -or $height -gt 8192 -or ($width % 2) -or ($height % 2)) {
    throw "Unsupported size ${width}x${height}"
  }
  if ($fps -le 0 -or $fps -gt 240) { throw "Unsupported frame rate $fps" }
  if (-not $Targets.Contains($target)) { throw "Unknown format '$target'" }
  if (-not $Ffmpeg) { throw "ffmpeg wasn't found. Install it (winget install ffmpeg) or put ffmpeg.exe in the VideoArray folder, then restart the helper." }

  # a render the page abandoned (closed tab) is replaced; a live one is not
  if ($script:Job) {
    if (((Get-Date) - $script:Job.lastSeen).TotalSeconds -lt 30) { throw 'Another render is still running.' }
    Stop-Render $true
  }

  $spec = $Targets[$target]
  $file = Unique-File (Clean-Name ([string]$options.name)) $spec[1]
  $fpsText = $fps.ToString([Globalization.CultureInfo]::InvariantCulture)
  # the sound posted to /audio, if the page names it
  $audioPath = $null
  $sound = ''
  if ($options.audio) {
    if (-not $script:Audio -or $script:Audio.token -ne [string]$options.audio) { throw 'The sound for this render is missing; render again.' }
    $audioPath = $script:Audio.path
    $script:Audio = $null
    $sound = "-i `"$audioPath`" -map 0:v -map 1:a $($AudioCodecs[$spec[1]]) -shortest "
  }
  $info = New-Object System.Diagnostics.ProcessStartInfo
  $info.FileName = $Ffmpeg
  $info.Arguments = "-hide_banner -loglevel warning -stats -n -f rawvideo -pix_fmt rgba -s ${width}x${height} -framerate $fpsText -i - $sound$($spec[2]) `"$file`""
  $info.UseShellExecute = $false
  $info.RedirectStandardInput = $true # frames go in here; ffmpeg's progress shows in this window
  $process = [System.Diagnostics.Process]::Start($info)

  $id = [guid]::NewGuid().ToString('N')
  $script:Job = @{
    id = $id; process = $process; stdin = $process.StandardInput.BaseStream; file = $file
    frameBytes = [long]$width * $height * 4; frames = 0; lastSeen = Get-Date; audio = $audioPath
  }
  Write-Host "  Rendering $($spec[0]) to $file"
  return @{ job = $id; file = $file }
}

function Get-RunningJob($request) {
  $id = $request.QueryString['job']
  if (-not $script:Job -or $script:Job.id -ne $id) { throw 'No such render (it may have been cancelled).' }
  $script:Job.lastSeen = Get-Date
  return $script:Job
}

# -- HTTP --
$AllowedOrigin = '^(null|https?://(localhost|127\.0\.0\.1)(:\d+)?)$'

function Send($response, [int]$status, $body, [string]$origin) {
  $response.StatusCode = $status
  if ($origin) { $response.Headers['Access-Control-Allow-Origin'] = $origin }
  $response.Headers['Access-Control-Allow-Methods'] = 'GET, POST, OPTIONS'
  $response.Headers['Access-Control-Allow-Headers'] = 'Content-Type'
  $response.Headers['Access-Control-Allow-Private-Network'] = 'true'
  $response.Headers['Access-Control-Max-Age'] = '600' # the browser asks permission once, not per frame
  $response.Headers['Cache-Control'] = 'no-store'
  if ($null -ne $body) {
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $body -Compress -Depth 4))
    $response.ContentType = 'application/json'
    $response.ContentLength64 = $bytes.Length
    $response.OutputStream.Write($bytes, 0, $bytes.Length)
  }
  $response.Close()
}

function Read-Json($request) {
  $reader = New-Object System.IO.StreamReader($request.InputStream, [Text.Encoding]::UTF8)
  return ConvertFrom-Json ($reader.ReadToEnd())
}

$Url = "http://localhost:$Port/"
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($Url)
try {
  $listener.Start()
} catch {
  Write-Host ''
  Write-Host "  Port $Port is already in use: the helper is probably already running in another window." -ForegroundColor Red
  Write-Host ''
  Read-Host 'Press Enter to close this window'
  exit 1
}

Write-Host ''
Write-Host "  VideoArray ffmpeg helper is running at $Url"
if ($Ffmpeg) { Write-Host "  ffmpeg: $Ffmpeg" } else {
  Write-Host '  ffmpeg was NOT found. Install it (winget install ffmpeg) or put ffmpeg.exe in the VideoArray' -ForegroundColor Red
  Write-Host '  folder, then close this window and start the helper again.' -ForegroundColor Red
}
Write-Host "  Renders are saved in: $OutDir"
Write-Host '  Keep this window open while rendering. Close it to stop the helper.'
Write-Host ''

try {
  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $request = $context.Request
    $response = $context.Response
    $origin = $request.Headers['Origin']
    try {
      if ($origin -and $origin -notmatch $AllowedOrigin) {
        Send $response 403 @{ error = 'This helper only answers the VideoArray page.' } $null
        continue
      }
      if ($request.HttpMethod -eq 'OPTIONS') { Send $response 204 $null $origin; continue }
      $path = $request.Url.AbsolutePath

      if ($request.HttpMethod -eq 'GET' -and $path -eq '/status') {
        $list = [ordered]@{}
        foreach ($key in $Targets.Keys) { $list[$key] = $Targets[$key][0] }
        Send $response 200 @{
          app = 'videoarray-ffmpeg-helper'; version = $Version; ffmpeg = $FfmpegVersion
          output = $OutDir; targets = $list; busy = [bool]$Job; audio = $true; proxies = $true
        } $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/proxy') {
        Send $response 200 (Start-Proxy $request) $origin
      } elseif ($request.HttpMethod -eq 'GET' -and $path -eq '/proxy') {
        Send $response 200 (Get-ProxyState (Get-ProxyJob $request)) $origin
      } elseif ($request.HttpMethod -eq 'GET' -and $path -eq '/proxy-file') {
        $proxyJob = Get-ProxyJob $request
        if ((Get-ProxyState $proxyJob).state -ne 'done') { throw 'That proxy is not finished.' }
        Send-File $response $proxyJob.output $origin
        Remove-Proxy
        Write-Host '  Proxy done.'
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/proxy-cancel') {
        if ($Proxy -and $Proxy.id -eq $request.QueryString['job']) {
          Remove-Proxy
          Write-Host '  Proxy cancelled.'
        }
        Send $response 200 @{ ok = $true } $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/audio') {
        Send $response 200 (Save-Audio $request) $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/start') {
        Send $response 200 (Start-Render (Read-Json $request)) $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/frame') {
        $render = Get-RunningJob $request
        if ($request.ContentLength64 -ne $render.frameBytes) {
          throw "A frame must be $($render.frameBytes) bytes, got $($request.ContentLength64)"
        }
        try {
          $request.InputStream.CopyTo($render.stdin)
          $render.stdin.Flush()
        } catch {
          $code = $null
          if ($render.process.HasExited) { $code = $render.process.ExitCode }
          Stop-Render $true
          throw "ffmpeg stopped (exit code $code): see the helper window for its message."
        }
        $render.frames++
        Send $response 200 @{ ok = $true } $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/finish') {
        $render = Get-RunningJob $request
        $render.stdin.Close()
        $render.process.WaitForExit()
        $code = $render.process.ExitCode
        $file = $render.file
        $frames = $render.frames
        if ($render.audio) { Remove-Audio $render.audio }
        $script:Job = $null
        if ($code -ne 0) {
          if (Test-Path -LiteralPath $file) { Remove-Item -LiteralPath $file -Force }
          throw "ffmpeg failed (exit code $code): see the helper window for its message."
        }
        Write-Host "  Done: $frames frames, saved $file"
        Send $response 200 @{ ok = $true; file = $file } $origin
      } elseif ($request.HttpMethod -eq 'POST' -and $path -eq '/cancel') {
        if ($Job -and $Job.id -eq $request.QueryString['job']) {
          Stop-Render $true
          Write-Host '  Cancelled.'
        }
        Send $response 200 @{ ok = $true } $origin
      } else {
        Send $response 404 @{ error = 'Not found' } $origin
      }
    } catch {
      try { Send $response 400 @{ error = $_.Exception.Message } $origin } catch {}
    }
  }
} finally {
  Stop-Render $true
  Remove-Proxy
  $listener.Stop()
}
