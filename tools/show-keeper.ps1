# show-keeper.ps1: starts VideoArray in Chrome and keeps the show going. Started by start-show.bat; works on Windows
# PowerShell 5.1, so plain ASCII and nothing newer than that.
#
# It watches from outside, over Chrome's own control connection (this computer only):
#   - Chrome gone (crashed, or ended by Windows): started again, and the show goes on where it was (ShowKeeper.resume).
#   - the page crashed or stuck (no answer for a minute), its picture standing still while it plays, or no graphics card for
#     two minutes: Chrome is ended and started again the same way.
#   - Chrome closed by hand: the keeper ends too.
# The window has a profile of its own. Only there, and only while the keeper runs, the page may use the sound inputs and the
# list of monitors without asking each time: nobody is there to answer after a crash.
#
# What happened is written to show-log.txt in the profile's folder, with the memory used every five minutes. Nothing leaves
# this computer, and the log names no project, clip or device.
param(
  [Parameter(Mandatory = $true)][string]$App,
  [Parameter(Mandatory = $true)][string]$Chrome,
  [string]$Data = '',
  [string]$More = '',       # more options for Chrome
  [int]$Every = 5,          # seconds between looks
  [int]$Wait = 20,          # seconds to wait for an answer...
  [int]$Misses = 3,         # ...and how many missing in a row mean it is stuck
  [int]$Still = 60,         # seconds a playing picture may stand still
  [int]$Dark = 120,         # seconds without a graphics card
  [int]$Report = 300        # seconds between lines about memory
)
$ErrorActionPreference = 'Stop'
if (-not $Data) { $Data = Join-Path $env:LOCALAPPDATA 'VideoArrayShow' }
New-Item -ItemType Directory -Force -Path $Data | Out-Null
$LogFile = Join-Path $Data 'show-log.txt'
$PortFile = Join-Path $Data 'DevToolsActivePort'
$Page = (New-Object System.Uri -ArgumentList $App).AbsoluteUri

function Say([string]$text) {
  $line = '{0}  {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $text
  Write-Host $line
  try { Add-Content -LiteralPath $LogFile -Value $line -Encoding ASCII } catch { }
}

# ---- Chrome's control connection ----
$script:Socket = $null
$script:Pending = $null
$script:Number = 0
$script:Buffer = New-Object byte[] 65536
$script:Dialog = $false

function Connect-Chrome([int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    if ($script:Process.HasExited) { return $false }
    if (Test-Path -LiteralPath $PortFile) {
      $lines = @(Get-Content -LiteralPath $PortFile -ErrorAction SilentlyContinue)
      if ($lines.Count -ge 2) {
        try {
          $socket = New-Object System.Net.WebSockets.ClientWebSocket
          $address = [Uri]('ws://127.0.0.1:{0}{1}' -f $lines[0], $lines[1])
          if ($socket.ConnectAsync($address, [Threading.CancellationToken]::None).Wait(5000)) {
            $script:Socket = $socket
            $script:Pending = $null
            return $true
          }
        } catch { }
      }
    }
    Start-Sleep -Milliseconds 300
  }
  return $false
}

# one message, or $null when none came in time (the read goes on: ending it would end the connection)
function Read-Message([int]$ms) {
  $until = (Get-Date).AddMilliseconds($ms)
  $bytes = New-Object System.IO.MemoryStream
  while ($true) {
    if (-not $script:Pending) {
      $part = New-Object 'System.ArraySegment[byte]' -ArgumentList @(, $script:Buffer)
      $script:Pending = $script:Socket.ReceiveAsync($part, [Threading.CancellationToken]::None)
    }
    $left = [int][Math]::Max(1, ($until - (Get-Date)).TotalMilliseconds)
    if ($bytes.Length -gt 0) { $left = 10000 } # (the rest of one is on its way)
    if (-not $script:Pending.Wait($left)) { return $null }
    $got = $script:Pending.Result
    $script:Pending = $null
    if ($got.MessageType -eq [System.Net.WebSockets.WebSocketMessageType]::Close) { throw 'the connection closed' }
    $bytes.Write($script:Buffer, 0, $got.Count)
    if ($got.EndOfMessage) { return [Text.Encoding]::UTF8.GetString($bytes.ToArray()) }
  }
}

# ask Chrome something: the answer, or $null when there is none in time. An answer that is an error throws.
function Ask([string]$method, $params = @{}, [string]$session = '', [int]$seconds = 20) {
  $script:Number++
  $id = $script:Number
  $message = @{ id = $id; method = $method; params = $params }
  if ($session) { $message.sessionId = $session }
  $text = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $message -Depth 8 -Compress))
  $part = New-Object 'System.ArraySegment[byte]' -ArgumentList @(, $text)
  $type = [System.Net.WebSockets.WebSocketMessageType]::Text
  if (-not $script:Socket.SendAsync($part, $type, $true, [Threading.CancellationToken]::None).Wait(10000)) { throw 'the connection is stuck' }
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    $raw = Read-Message ([int][Math]::Max(1, ($until - (Get-Date)).TotalMilliseconds))
    if (-not $raw) { return $null }
    $answer = ConvertFrom-Json $raw
    if ($answer.method -eq 'Page.javascriptDialogOpening') { $script:Dialog = $true }
    if ($answer.method -eq 'Page.javascriptDialogClosed') { $script:Dialog = $false }
    if ($answer.id -ne $id) { continue }
    if ($answer.error) { throw $answer.error.message }
    return $answer.result
  }
  return $null
}

# run something in a page as if a key had been pressed there (sound, windows and full screen need that)
function Invoke-Page([string]$session, [string]$code, [int]$seconds = 20) {
  $params = @{ expression = $code; returnByValue = $true; awaitPromise = $true; userGesture = $true }
  $answer = Ask 'Runtime.evaluate' $params $session $seconds
  if ($null -eq $answer) { return $null }
  if ($answer.exceptionDetails) { throw $answer.exceptionDetails.text }
  return $answer.result.value
}

function Open-Session([string]$target) {
  return (Ask 'Target.attachToTarget' @{ targetId = $target; flatten = $true }).sessionId
}

function Get-Pages { return @((Ask 'Target.getTargets').targetInfos | Where-Object { $_.type -eq 'page' }) }

# ---- the show ----
function Start-Chrome {
  Remove-Item -LiteralPath $PortFile -Force -ErrorAction SilentlyContinue
  $options = @(
    ('--user-data-dir="{0}"' -f $Data)
    '--no-first-run --no-default-browser-check --hide-crash-restore-bubble'
    '--remote-debugging-port=0'
    '--disable-gpu-process-crash-limit'
    '--disable-popup-blocking --autoplay-policy=no-user-gesture-required'
    '--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling'
    $More
    ('"{0}"' -f $script:Address)
  )
  $script:Process = Start-Process -FilePath $Chrome -ArgumentList ($options -join ' ') -PassThru
  $null = $script:Process.Handle # (without this its exit code can't be read later)
  $script:Dialog = $false
}

function Stop-Chrome {
  try { if ($script:Socket) { $script:Socket.Dispose() } } catch { }
  $script:Socket = $null
  try { if (-not $script:Process.HasExited) { $script:Process.Kill(); [void]$script:Process.WaitForExit(15000) } } catch { }
  Start-Sleep -Seconds 2
}

# the app's page, once it is there and up -> its session, or $null
function Find-App([int]$seconds) {
  $until = (Get-Date).AddSeconds($seconds)
  while ((Get-Date) -lt $until) {
    $target = Get-Pages | Where-Object { $_.url -like 'file:*index.html*' } | Select-Object -First 1
    if ($target) {
      $session = Open-Session $target.targetId
      [void](Ask 'Page.enable' @{} $session)
      while ((Get-Date) -lt $until) {
        if ((Invoke-Page $session "typeof ShowKeeper === 'object' && !!UI.view && document.readyState === 'complete'") -eq $true) { return $session }
        Start-Sleep -Milliseconds 500
      }
    }
    Start-Sleep -Milliseconds 500
  }
  return $null
}

function Resume-Show([string]$session) {
  $said = Invoke-Page $session 'ShowKeeper.resume().then((r) => JSON.stringify(r))' 60
  if (-not $said -or $said -eq 'null') { Say 'There was nothing playing to go on with.'; return }
  $result = ConvertFrom-Json $said
  Say ('The show goes on: {0} monitor(s), sound input {1}' -f $result.screens, $(if ($result.input) { 'on' } else { 'off' }))
  foreach ($problem in @($result.problems)) { if ($problem) { Say ('  but {0}' -f $problem) } }
  foreach ($one in Get-Pages) {
    if ($one.title -notlike 'VideoArray, Monitor*') { continue }
    try { [void](Invoke-Page (Open-Session $one.targetId) 'document.documentElement.requestFullscreen().then(() => true, () => false)' 10) } catch { }
  }
}

# Chrome's processes: @{ gpu = its id; text = their memory }
function Get-Chrome {
  $sums = @{}
  $gpu = 0
  foreach ($one in (Ask 'SystemInfo.getProcessInfo').processInfo) {
    $kind = switch ($one.type) { 'GPU' { 'graphics' } 'renderer' { 'page' } 'browser' { 'browser' } default { 'other' } }
    if ($kind -eq 'graphics') { $gpu = $one.id }
    $process = Get-Process -Id $one.id -ErrorAction SilentlyContinue
    if ($process) { $sums[$kind] += $process.PrivateMemorySize64 / 1MB }
  }
  $text = (('browser', 'page', 'graphics', 'other') | ForEach-Object { '{0} {1:n0}' -f $_, [double]$sums[$_] }) -join ', '
  try {
    $system = Get-CimInstance Win32_OperatingSystem -ErrorAction Stop
    $text += '; free on the computer {0:n0}, still to give {1:n0}' -f ($system.FreePhysicalMemory / 1KB), ($system.FreeVirtualMemory / 1KB)
  } catch { }
  return @{ gpu = $gpu; text = "MB: $text" }
}

# what Windows itself wrote down about the graphics card or Chrome lately
function Show-WindowsEvents([datetime]$since) {
  try {
    Get-WinEvent -FilterHashtable @{ LogName = 'System', 'Application'; StartTime = $since; Level = 1, 2, 3 } -ErrorAction Stop |
      Where-Object { $_.ProviderName -match 'Display|igfx|nvlddmkm|amdkmdag|Application Error|Resource-Exhaustion' } |
      Select-Object -First 5 |
      ForEach-Object { Say ('  Windows: {0} {1}' -f $_.ProviderName, $_.Id) }
  } catch { }
}

# watches until something is wrong -> why, or '' when Chrome has ended
function Watch-Show([string]$session) {
  $missed = 0
  $frames = -1
  $movedAt = $litAt = $reportAt = Get-Date
  $gpu = 0
  while ($true) {
    if ($script:Process.WaitForExit($Every * 1000)) { return '' }
    $now = Get-Date
    try {
      $raw = Invoke-Page $session 'JSON.stringify(ShowKeeper.pulse())' $Wait
    } catch {
      if ($script:Process.WaitForExit(3000)) { return '' }
      if ($script:Socket.State -ne 'Open') { return 'lost the connection to Chrome' }
      $raw = $null # (the page was loaded again, or has crashed)
      try { $again = Find-App 30 } catch { $again = $null }
      if ($again) { $session = $again; $missed = 0; continue }
    }
    if (-not $raw) {
      if ($script:Dialog) { continue } # (a question is waiting for its answer)
      $missed++
      if ($missed -ge $Misses) { return 'the page does not answer' }
      continue
    }
    $missed = 0
    $pulse = ConvertFrom-Json $raw
    if (-not $pulse.playing -or $pulse.frames -ne $frames) { $movedAt = $now }
    $frames = $pulse.frames
    if (-not $pulse.playing -or -not $pulse.wants -or $pulse.graphics) { $litAt = $now }
    if (($now - $movedAt).TotalSeconds -gt $Still) { return 'the picture stands still' }
    if (($now - $litAt).TotalSeconds -gt $Dark) { return 'the graphics card does not come back' }
    try {
      $chrome = Get-Chrome
      if ($gpu -and $chrome.gpu -and $chrome.gpu -ne $gpu) {
        Say ('Chrome''s graphics process went down and came back. {0}' -f $chrome.text)
        Show-WindowsEvents $now.AddMinutes(-2)
      }
      if ($chrome.gpu) { $gpu = $chrome.gpu }
      if ($now -ge $reportAt) {
        $reportAt = $now.AddSeconds($Report)
        Say ('{0}, {1} fps, {2} monitor(s). {3}' -f $(if ($pulse.playing) { 'playing' } else { 'paused' }), $pulse.fps, $pulse.screens, $chrome.text)
      }
    } catch { }
  }
}

Say 'Started. Leave this window open: it starts the show again if Chrome goes down. Close Chrome to end.'
$again = $false
$pause = 2
while ($true) {
  $began = Get-Date
  $why = ''
  # (the launch window only the first time: after a crash nobody is there to click it away)
  $script:Address = $(if ($again) { "$Page#continue" } else { $Page })
  Start-Chrome
  try {
    if (Connect-Chrome 60) {
      # (kept for as long as this connection is)
      [void](Ask 'Browser.grantPermissions' @{ permissions = @('windowManagement', 'audioCapture') })
      $session = Find-App 60
      if (-not $session) { $why = 'the app did not come up' }
      else {
        if ($again) { Resume-Show $session }
        $why = Watch-Show $session
      }
    } elseif (-not $script:Process.HasExited) { $why = 'Chrome did not come up' }
  } catch {
    if (-not $script:Process.WaitForExit(3000)) { $why = "something went wrong: $($_.Exception.Message)" }
  }
  if (-not $why) {
    $script:Process.WaitForExit()
    $code = $script:Process.ExitCode
    if ($code -eq 0) {
      if (((Get-Date) - $began).TotalSeconds -lt 10 -and -not (Test-Path -LiteralPath $PortFile)) { Say 'The show is open already in another window: close that one first.' }
      else { Say 'Chrome was closed. Done.' }
      break
    }
    $why = 'Chrome ended by itself (code 0x{0:X8})' -f $code
  }
  Say "Starting again: $why."
  Show-WindowsEvents (Get-Date).AddMinutes(-3)
  Stop-Chrome
  $again = $true
  # a computer that is in trouble gets its breath back, but the show is never given up
  if (((Get-Date) - $began).TotalSeconds -lt 120) { $pause = [Math]::Min(30, $pause * 2) } else { $pause = 2 }
  Start-Sleep -Seconds $pause
}
