<#
  Starts VAAYU on this laptop with one command:  .\start-vaayu.cmd   (or: powershell -File start-vaayu.ps1)

  1. Checks prerequisites (Node 22+, apps/backend/.env, backend packages).
  2. Makes sure PostgreSQL and Redis are reachable. If not, starts them: Docker
     (docker compose, needs a .env next to docker-compose.yml) or the Windows services.
  3. Applies the database schema (safe to repeat) and rebuilds the web portals.
  4. Starts the backend on http://localhost:4000 and waits until /health/ready says UP.

  Options:
    -SkipBuild       do not rebuild the web portals
    -SkipMigrations  do not apply the database schema
    -NoBrowser       do not open the customer portal when ready
  Stop the server with Ctrl+C in this window.
#>
param(
  [switch]$SkipBuild,
  [switch]$SkipMigrations,
  [switch]$NoBrowser
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root 'apps\backend'
$envFile = Join-Path $backend '.env'

function Step($msg) { Write-Host "`n==> $msg" -ForegroundColor Cyan }
function Ok($msg)   { Write-Host "    OK  $msg" -ForegroundColor Green }
function Warn($msg) { Write-Host "    !!  $msg" -ForegroundColor Yellow }
function Fail($msg) { Write-Host "    XX  $msg" -ForegroundColor Red; exit 1 }

# Reads KEY=value lines from apps/backend/.env (comments and blank lines ignored).
function Read-DotEnv($path) {
  $vars = @{}
  foreach ($line in Get-Content $path) {
    if ($line -match '^\s*#' -or $line -notmatch '=') { continue }
    $k, $v = $line -split '=', 2
    $vars[$k.Trim()] = $v.Trim().Trim('"').Trim("'")
  }
  return $vars
}

# Returns host and port from a postgres:// or redis:// URL, with defaults.
function Get-HostPort($url, $defaultPort) {
  if (-not $url) { return @('127.0.0.1', $defaultPort) }
  try { $u = [Uri]$url; $p = if ($u.Port -gt 0) { $u.Port } else { $defaultPort }; return @($u.Host, $p) }
  catch { return @('127.0.0.1', $defaultPort) }
}

function Test-Port($hostName, $port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $wait = $client.BeginConnect($hostName, $port, $null, $null)
    if (-not $wait.AsyncWaitHandle.WaitOne(1500)) { return $false }
    $client.EndConnect($wait); return $true
  } catch { return $false } finally { $client.Close() }
}

function Wait-Port($hostName, $port, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) { if (Test-Port $hostName $port) { return $true }; Start-Sleep -Seconds 1 }
  return $false
}

# Tries Docker first, then Windows services whose name matches the pattern.
function Start-Dependency($label, $composeService, $servicePattern, $hostName, $port) {
  if (Test-Port $hostName $port) { Ok "$label is running on ${hostName}:$port"; return }
  Warn "$label is not reachable on ${hostName}:$port, trying to start it"

  $docker = Get-Command docker -ErrorAction SilentlyContinue
  if ($docker -and (Test-Path (Join-Path $root '.env'))) {
    Push-Location $root
    try { docker compose up -d $composeService | Out-Host } catch { Warn "docker compose failed: $($_.Exception.Message)" }
    Pop-Location
    if (Wait-Port $hostName $port 60) { Ok "$label started with Docker"; return }
  }

  $svc = Get-Service -ErrorAction SilentlyContinue | Where-Object { $_.Name -like $servicePattern -or $_.DisplayName -like $servicePattern } | Select-Object -First 1
  if ($svc) {
    try { Start-Service $svc.Name; Write-Host "    starting Windows service $($svc.Name)" }
    catch { Warn "Could not start service $($svc.Name) (try running this window as Administrator): $($_.Exception.Message)" }
    if (Wait-Port $hostName $port 30) { Ok "$label started (Windows service $($svc.Name))"; return }
  }

  Fail "$label is not running and could not be started. Start it yourself (Docker Desktop, or the $label Windows service) and run this again."
}

# --- 1. Prerequisites -------------------------------------------------------------
Step 'Checking prerequisites'
$node = Get-Command node -ErrorAction SilentlyContinue
if (-not $node) { Fail 'Node.js is not installed. Install Node 22 LTS from https://nodejs.org and run this again.' }
$nodeVersion = (& node --version).TrimStart('v')
if ([int]($nodeVersion.Split('.')[0]) -lt 22) { Fail "Node $nodeVersion found; VAAYU needs Node 22 or newer." }
Ok "Node $nodeVersion"

if (-not (Test-Path $envFile)) { Fail "apps\backend\.env is missing. Copy apps\backend\.env.example to .env and fill in the secrets." }
$cfg = Read-DotEnv $envFile
foreach ($key in @('JWT_SECRET', 'DATABASE_URL')) {
  if (-not $cfg[$key]) { Fail "$key is empty in apps\backend\.env" }
}
Ok 'apps\backend\.env found'

# Install on first run, and again whenever package-lock.json changed since the last install.
$installedLock = Join-Path $backend 'node_modules\.package-lock.json'
$wantedLock = Join-Path $backend 'package-lock.json'
if (-not (Test-Path $installedLock) -or ((Get-Item $wantedLock).LastWriteTime -gt (Get-Item $installedLock).LastWriteTime)) {
  Step 'Installing backend packages'
  Push-Location $backend; npm install; $code = $LASTEXITCODE; Pop-Location
  if ($code -ne 0) { Fail 'npm install failed' }
}
Ok 'Backend packages installed'

# Wallet: simulated money is refused when NODE_ENV=production unless explicitly allowed.
if ($cfg['NODE_ENV'] -eq 'production' -and $cfg['ALLOW_SIMULATED_WALLET_IN_PRODUCTION'] -ne 'true' -and ($cfg['WALLET_GATEWAY'] -eq $null -or $cfg['WALLET_GATEWAY'] -eq 'SIMULATED')) {
  Warn 'NODE_ENV=production: wallet top-ups and payouts will be refused (no real payment provider yet).'
  Warn 'For laptop testing add  ALLOW_SIMULATED_WALLET_IN_PRODUCTION=true  to apps\backend\.env, or set NODE_ENV=development.'
}

# --- 2. PostgreSQL and Redis ------------------------------------------------------
Step 'Checking PostgreSQL and Redis'
$pg = Get-HostPort $cfg['DATABASE_URL'] 5432
Start-Dependency 'PostgreSQL' 'vaayu_postgres' 'postgresql*' $pg[0] $pg[1]
if ($cfg['REDIS_URL']) {
  $rd = Get-HostPort $cfg['REDIS_URL'] 6379
  Start-Dependency 'Redis' 'vaayu_redis' '*redis*' $rd[0] $rd[1]
} else {
  Warn 'REDIS_URL is not set; the backend will use its in-memory fallback (development only).'
}

Push-Location $backend
try {
  # --- 3. Schema and portals ------------------------------------------------------
  # A database created as WIN1252 cannot store the rupee sign or Indian-language text, and one rejected
  # save blocks every later save. This converts it to UTF8 once (the old copy is kept); otherwise it does nothing.
  Step 'Checking the database text encoding'
  node src/db/convertDatabaseToUtf8.js | Out-Host
  if ($LASTEXITCODE -ne 0) { Warn 'Could not convert the database to UTF8; the rupee sign and Indian-language text will fail to save.' } else { Ok 'Database stores UTF8 text' }

  if (-not $SkipMigrations) {
    Step 'Applying database schema (safe to repeat)'
    node src/db/runLedgerMigrations.js | Select-Object -Last 1 | Out-Host
    if ($LASTEXITCODE -ne 0) {
      Warn 'Schema step failed. If DATABASE_URL is a limited user, set DATABASE_ADMIN_URL in .env. Continuing with the existing schema.'
    } else { Ok 'Schema up to date' }
  }

  if (-not $SkipBuild) {
    Step 'Building web portals'
    node scripts/build-portals.js | Select-Object -Last 2 | Out-Host
    if ($LASTEXITCODE -ne 0) { Fail 'Portal build failed (see the messages above).' }
    Ok 'Portals built'
  }

  # --- 4. Backend -----------------------------------------------------------------
  $port = if ($cfg['PORT']) { $cfg['PORT'] } else { '4000' }
  if (Test-Port '127.0.0.1' ([int]$port)) { Fail "Port $port is already in use. Is VAAYU already running in another window?" }

  Step "Starting backend on http://localhost:$port"
  $server = Start-Process -FilePath 'node' -ArgumentList 'src/server_bootstrap.js' -WorkingDirectory $backend -NoNewWindow -PassThru

  $ready = $false
  for ($i = 0; $i -lt 60; $i++) {
    Start-Sleep -Seconds 1
    if ($server.HasExited) { Fail "Backend stopped during startup (exit code $($server.ExitCode)). See the messages above." }
    try {
      $health = Invoke-RestMethod -Uri "http://127.0.0.1:$port/health/ready" -TimeoutSec 3
      if ($health.status -eq 'UP') { $ready = $true; break }
    } catch { }
  }
  if (-not $ready) { Warn 'Backend is running but /health/ready is not UP yet; check the log above.' }
  else { Ok 'Backend ready' }

  Write-Host ''
  Write-Host '  Customer portal : http://localhost:'$port'/'                -ForegroundColor White
  Write-Host '  Driver portal   : http://localhost:'$port'/driver/index.html' -ForegroundColor White
  Write-Host '  Merchant portal : http://localhost:'$port'/merchant.html'   -ForegroundColor White
  Write-Host '  Admin portal    : http://localhost:'$port'/admin.html'      -ForegroundColor White
  Write-Host '  Press Ctrl+C to stop.' -ForegroundColor DarkGray
  if (-not $NoBrowser -and $ready) { Start-Process "http://localhost:$port/" }

  Wait-Process -Id $server.Id
} finally {
  if ($server -and -not $server.HasExited) { Stop-Process -Id $server.Id -Force }
  Pop-Location
}
