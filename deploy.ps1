param(
  [string]$Message = '',
  [string]$HostName = 'ubersreik',
  [string]$FallbackHostName = 'ubersreik-remote',
  [string]$RemotePath = '/home/ante/projects/quiz',
  [switch]$AutoCommit,
  [switch]$SkipChecks,
  [switch]$SkipPush
)

$ErrorActionPreference = 'Stop'

function Invoke-Step {
  param(
    [string]$Label,
    [scriptblock]$Action
  )
  Write-Host "`n==> $Label" -ForegroundColor Cyan
  & $Action
  if ($LASTEXITCODE -ne 0) {
    throw "Steget '$Label' misslyckades (exit code $LASTEXITCODE)."
  }
}

if (-not $SkipChecks) {
  Invoke-Step 'Kör typecheck' { npm run typecheck }
  Invoke-Step 'Kör tester' { npm test }
}

if (-not $SkipPush) {
  $dirty = git status --porcelain
  if ($dirty) {
    if (-not $AutoCommit -and -not $Message.Trim()) {
      Write-Host "`nArbetskatalogen har ocommitade ändringar:" -ForegroundColor Yellow
      git status -s
      throw 'Stoppar för att undvika oavsiktlig git add -A. Commita manuellt eller kör med -Message "..." eller -AutoCommit.'
    }
    $commitMsg = if ($Message.Trim()) { $Message.Trim() } else { "deploy: $(Get-Date -Format 'yyyy-MM-dd HH:mm')" }
    Invoke-Step "Commitar ändringar ($commitMsg)" {
      git add -A
      if ($LASTEXITCODE -eq 0) {
        git commit -m $commitMsg
      }
    }
  } else {
    Write-Host "`n==> Arbetskatalogen är ren, inget att commita." -ForegroundColor DarkGray
  }

  Invoke-Step 'Pushar till GitHub' { git push }
}

$targetHost = $HostName
if ($FallbackHostName -and $FallbackHostName -ne $HostName) {
  Write-Host "`n==> Kontrollerar SSH-anslutning till $HostName..." -ForegroundColor Cyan
  $prevEap = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  ssh -o BatchMode=yes -o ConnectTimeout=3 $HostName "exit 0" 2>$null
  $probeExit = $LASTEXITCODE
  $ErrorActionPreference = $prevEap
  if ($probeExit -ne 0) {
    Write-Host "    $HostName svarade inte, byter till fallback $FallbackHostName." -ForegroundColor Yellow
    $targetHost = $FallbackHostName
  }
}

$mp3Files = Get-ChildItem -Path 'public/music' -Filter '*.mp3' -ErrorAction SilentlyContinue
if ($mp3Files -and $mp3Files.Count -gt 0) {
  Invoke-Step "Synkar $($mp3Files.Count) MP3-filer till $targetHost ($RemotePath/public/music)" {
    ssh $targetHost "mkdir -p '$RemotePath/public/music'"
    if ($LASTEXITCODE -eq 0) {
      scp public/music/*.mp3 "${targetHost}:$RemotePath/public/music/"
    }
  }
}

$remoteCmd = "set -e; cd '$RemotePath' && git pull --ff-only && printf 'RPi5 commit: %s\n' `$(git rev-parse --short HEAD) && docker compose up -d --build && sleep 2 && curl -fsS http://127.0.0.1:8088/api/health && echo '' && curl -fsSI http://127.0.0.1:8088 | head -n 1"

Invoke-Step "Deployar till $targetHost ($RemotePath)" {
  ssh $targetHost $remoteCmd
}

Write-Host "`n✓ Klart! Livslinjen är uppdaterad och live på https://quiz.ante.pub" -ForegroundColor Green
