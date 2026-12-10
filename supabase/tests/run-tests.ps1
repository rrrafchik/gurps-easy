param(
  [string]$PsqlPath = "$env:LOCALAPPDATA\gurps-easy-dev\pgsql\bin\psql.exe",
  [string]$PgHost = '127.0.0.1',
  [int]$Port = 55432,
  [string]$PgUser = 'postgres',
  [string]$Database = 'gurps_easy_test'
)

$ErrorActionPreference = 'Stop'
$env:PGCLIENTENCODING = 'UTF8'

. (Join-Path $PSScriptRoot 'common.ps1')

# Защита от удаления рабочих баз (аудит GE-004-AUD-06).
# Разрешено пересоздавать только специально предназначенные тестовые базы.
$Database = Assert-SafeTestDatabase -Name $Database
$quotedDatabase = Quote-Identifier -Name $Database

if (-not (Test-Path $PsqlPath)) {
  throw "psql not found: $PsqlPath"
}

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$migrationsDir = Join-Path $repoRoot 'supabase\migrations'
$testsDir = $PSScriptRoot

function Invoke-Psql {
  param(
    [string]$DatabaseName,
    [string[]]$Extra
  )

  $arguments = @('-h', $PgHost, '-p', "$Port", '-U', $PgUser, '-v', 'ON_ERROR_STOP=1', '-d', $DatabaseName) + $Extra
  & $PsqlPath @arguments
  if ($LASTEXITCODE -ne 0) {
    throw "psql failed with code ${LASTEXITCODE}: $($Extra -join ' ')"
  }
}

Write-Host "== Prepare test database: $Database =="
Write-Host "WARNING: database $Database will be dropped and recreated."
Invoke-Psql -DatabaseName 'postgres' -Extra @(
  '-c', "drop database if exists $quotedDatabase;",
  '-c', "create database $quotedDatabase encoding 'UTF8' template template0;"
)

Write-Host '== Supabase compatibility shim =='
Invoke-Psql -DatabaseName $Database -Extra @('-q', '-f', (Join-Path $testsDir 'bootstrap.sql'))

Write-Host '== Migrations =='
Get-ChildItem -Path $migrationsDir -Filter '*.sql' |
  Sort-Object Name |
  ForEach-Object {
    Write-Host "   $($_.Name)"
    Invoke-Psql -DatabaseName $Database -Extra @('-q', '-f', $_.FullName)
  }

Write-Host '== Tests =='
Push-Location $testsDir
try {
  Get-ChildItem -Path $testsDir -Filter '*.sql' |
    Where-Object { $_.Name -match '^\d+_' } |
    Sort-Object Name |
    ForEach-Object {
      Write-Host "   $($_.Name)"
      Invoke-Psql -DatabaseName $Database -Extra @('-q', '-f', $_.FullName)
    }
}
finally {
  Pop-Location
}

Write-Host 'All database tests passed.'
