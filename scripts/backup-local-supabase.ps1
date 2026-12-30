[CmdletBinding()]
param(
    [string]$ContainerName = "supabase_db_gurps-easy",
    [string]$BackupRoot = "backups"
)

$ErrorActionPreference = "Stop"

function Invoke-DockerChecked {
    param([string[]]$Arguments, [string]$Action)
    & docker @Arguments | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Docker command failed while $Action (exit code $LASTEXITCODE)."
    }
}

if ($ContainerName -notmatch '^[A-Za-z0-9_.-]+$') {
    throw "Invalid container name."
}

$dockerInfo = & docker info --format '{{.ServerVersion}}' 2>$null
if ($LASTEXITCODE -ne 0 -or -not $dockerInfo) {
    throw "Docker Engine is unavailable. Start Docker Desktop and the local Supabase stack first."
}

$running = & docker inspect --format '{{.State.Running}}' $ContainerName 2>$null
if ($LASTEXITCODE -ne 0 -or $running -ne "true") {
    throw "PostgreSQL container '$ContainerName' is not running. No backup was created."
}

$timestamp = (Get-Date).ToUniversalTime().ToString("yyyyMMdd-HHmmss") + "-" + [guid]::NewGuid().ToString("N").Substring(0, 8)
$backupDirectory = Join-Path $BackupRoot "gurps-easy-$timestamp"
New-Item -ItemType Directory -Force -Path $backupDirectory | Out-Null
$backupDirectory = (Resolve-Path $backupDirectory).Path

$databaseArchive = "database.dump"
$globalsSql = "globals.sql"
$containerTemp = "/tmp/gurps-easy-backup-$timestamp"

try {
    Invoke-DockerChecked -Arguments @("exec", $ContainerName, "mkdir", "-p", $containerTemp) -Action "creating temporary backup directory"

    # Custom-format pg_dump contains application data and Supabase Auth tables in PostgreSQL.
    Invoke-DockerChecked -Arguments @(
        "exec", $ContainerName, "pg_dump",
        "-U", "postgres", "-d", "postgres",
        "--format=custom", "--no-owner", "--no-privileges",
        "--file=$containerTemp/$databaseArchive"
    ) -Action "dumping PostgreSQL database"

    # Capture global role definitions without password hashes.
    Invoke-DockerChecked -Arguments @(
        "exec", $ContainerName, "pg_dumpall",
        "-U", "postgres", "--globals-only", "--no-role-passwords",
        "--file=$containerTemp/$globalsSql"
    ) -Action "dumping PostgreSQL global definitions"

    Invoke-DockerChecked -Arguments @(
        "cp", "$($ContainerName):$containerTemp/$databaseArchive",
        (Join-Path $backupDirectory $databaseArchive)
    ) -Action "copying database archive"

    Invoke-DockerChecked -Arguments @(
        "cp", "$($ContainerName):$containerTemp/$globalsSql",
        (Join-Path $backupDirectory $globalsSql)
    ) -Action "copying global definitions"

    # Ask pg_restore to parse the archive table of contents before declaring success.
    Invoke-DockerChecked -Arguments @(
        "exec", $ContainerName, "pg_restore", "--list",
        "$containerTemp/$databaseArchive"
    ) -Action "validating database archive"

    $commit = $null
    if (Get-Command git -ErrorAction SilentlyContinue) {
        $commit = (& git rev-parse HEAD 2>$null)
        if ($LASTEXITCODE -ne 0) { $commit = $null }
    }

    $files = @($databaseArchive, $globalsSql) | ForEach-Object {
        $path = Join-Path $backupDirectory $_
        $item = Get-Item $path
        [ordered]@{
            name = $_
            size_bytes = $item.Length
            sha256 = (Get-FileHash -Algorithm SHA256 -Path $path).Hash.ToLowerInvariant()
        }
    }

    $manifest = [ordered]@{
        format_version = 1
        created_at_utc = (Get-Date).ToUniversalTime().ToString("o")
        database = "postgres"
        postgres_container = $ContainerName
        repository_commit = $commit
        files = $files
        includes = @(
            "PostgreSQL schemas and rows, including Supabase Auth database records",
            "PostgreSQL global role definitions without role password hashes"
        )
        excludes = @(
            "Docker/Supabase environment secrets and deployment configuration",
            "External Supabase Storage object files (if Storage is enabled)",
            "Files outside PostgreSQL volumes"
        )
        restore_warning = "Restore only into a separate compatible Supabase environment after reviewing GE-026. Never restore over a live database as an ad-hoc recovery step."
    }

    $manifest | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -Path (Join-Path $backupDirectory "manifest.json")

    Write-Host ""
    Write-Host "BACKUP CREATED AND ARCHIVE VALIDATED"
    Write-Host "Directory: $backupDirectory"
    Write-Host "Database archive: $databaseArchive"
    Write-Host "Globals: $globalsSql"
    Write-Host "Manifest: manifest.json"
    Write-Host "Keep this directory private: the database dump contains account and campaign data."
}
catch {
    if (Test-Path $backupDirectory) {
        Remove-Item -Recurse -Force $backupDirectory
    }
    throw
}
finally {
    & docker exec $ContainerName rm -rf $containerTemp 2>$null | Out-Null
}
