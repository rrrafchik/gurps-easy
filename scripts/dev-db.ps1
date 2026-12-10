<#
.SYNOPSIS
  Локальный PostgreSQL для разработки GURPS Easy v2 (без Docker и без прав администратора).

.DESCRIPTION
  Управляет переносным кластером PostgreSQL, распакованным в
  %LOCALAPPDATA%\gurps-easy-dev\pgsql. Данные и журнал лежат рядом,
  вне репозитория, поэтому в git ничего не попадает.

.EXAMPLE
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 init
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 start
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 status
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 psql
  powershell -NoProfile -ExecutionPolicy Bypass -File scripts\dev-db.ps1 stop
#>
param(
  [Parameter(Position = 0)]
  [ValidateSet('init', 'start', 'stop', 'status', 'psql', 'reset')]
  [string]$Command = 'status',

  [int]$Port = 55432,
  [string]$Root = (Join-Path $env:LOCALAPPDATA 'gurps-easy-dev'),
  [string]$DevDatabase = 'gurps_easy_dev'
)

$ErrorActionPreference = 'Stop'
$env:PGCLIENTENCODING = 'UTF8'

$binDir = Join-Path $Root 'pgsql\bin'
$dataDir = Join-Path $Root 'pgdata'
$logFile = Join-Path $Root 'pg.log'
$pgCtl = Join-Path $binDir 'pg_ctl.exe'
$initdb = Join-Path $binDir 'initdb.exe'
$psql = Join-Path $binDir 'psql.exe'

$serverOptions = "-p $Port -c listen_addresses=127.0.0.1"

function Assert-Binaries {
  if (-not (Test-Path $pgCtl)) {
    throw "PostgreSQL not found in $binDir. Extract the EDB binaries first (see docs/deployment/local-postgres.md)."
  }
}

function Test-Cluster {
  return (Test-Path (Join-Path $dataDir 'PG_VERSION'))
}

function Test-Running {
  & $pgCtl -D $dataDir status *> $null
  return ($LASTEXITCODE -eq 0)
}

switch ($Command) {
  'init' {
    Assert-Binaries
    if (Test-Cluster) {
      Write-Host "Cluster already exists: $dataDir"
      break
    }
    New-Item -ItemType Directory -Force -Path $Root | Out-Null
    & $initdb -D $dataDir -U postgres --auth=trust --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) { throw "initdb failed with code $LASTEXITCODE" }
    Write-Host "Cluster initialized: $dataDir"
  }

  'start' {
    Assert-Binaries
    if (-not (Test-Cluster)) {
      throw "Cluster not initialized. Run: scripts\dev-db.ps1 init"
    }
    if (Test-Running) {
      Write-Host "Server already running on port $Port"
      break
    }
    & $pgCtl -D $dataDir -o $serverOptions -l $logFile -w start
    if ($LASTEXITCODE -ne 0) {
      Get-Content $logFile -ErrorAction SilentlyContinue | Select-Object -Last 20
      throw "pg_ctl start failed with code $LASTEXITCODE"
    }
    $exists = & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -tAc `
      "select 1 from pg_database where datname = '$DevDatabase'"
    if ($exists -ne '1') {
      & $psql -h 127.0.0.1 -p $Port -U postgres -d postgres -v ON_ERROR_STOP=1 `
        -c "create database $DevDatabase encoding 'UTF8' template template0;"
      if ($LASTEXITCODE -ne 0) { throw "Failed to create database $DevDatabase" }
      Write-Host "Database created: $DevDatabase"
    }
    Write-Host "PostgreSQL is running on 127.0.0.1:$Port (db: $DevDatabase)"
  }

  'stop' {
    Assert-Binaries
    if (-not (Test-Running)) {
      Write-Host 'Server is not running.'
      break
    }
    & $pgCtl -D $dataDir -m fast -w stop
    if ($LASTEXITCODE -ne 0) { throw "pg_ctl stop failed with code $LASTEXITCODE" }
    Write-Host 'Server stopped.'
  }

  'status' {
    Assert-Binaries
    if (-not (Test-Cluster)) {
      Write-Host "Cluster not initialized: $dataDir"
      break
    }
    if (Test-Running) {
      Write-Host "Server is running (port $Port, data: $dataDir)"
    }
    else {
      Write-Host "Server is stopped (data: $dataDir)"
    }
  }

  'psql' {
    Assert-Binaries
    & $psql -h 127.0.0.1 -p $Port -U postgres -d $DevDatabase
  }

  'reset' {
    Assert-Binaries
    if (Test-Running) { throw 'Stop the server before reset.' }
    if (Test-Cluster) {
      Remove-Item -Recurse -Force $dataDir
      Write-Host "Cluster removed: $dataDir"
    }
    Write-Host 'Run init and start to create a fresh cluster.'
  }
}
