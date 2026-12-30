[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)]
    [string]$BackupDirectory,
    [string]$ContainerName = "supabase_db_gurps-easy"
)

$ErrorActionPreference = "Stop"
$directory = (Resolve-Path -LiteralPath $BackupDirectory).Path
$manifestPath = Join-Path $directory "manifest.json"
if (-not (Test-Path -LiteralPath $manifestPath -PathType Leaf)) {
    throw "manifest.json not found. This directory is not a recognized GURPS Easy backup."
}

$manifest = Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json
if ($manifest.format_version -ne 1 -or $manifest.database -ne "postgres") {
    throw "Unsupported backup manifest format."
}
if (-not $manifest.files -or $manifest.files.Count -lt 2) {
    throw "Backup manifest does not contain the expected database and globals files."
}

foreach ($record in $manifest.files) {
    $filePath = Join-Path $directory $record.name
    if (-not (Test-Path -LiteralPath $filePath -PathType Leaf)) {
        throw "Backup file missing: $($record.name)"
    }
    $item = Get-Item -LiteralPath $filePath
    if ($item.Length -ne [long]$record.size_bytes) {
        throw "Size mismatch for $($record.name). Backup may be incomplete."
    }
    $actualHash = (Get-FileHash -Algorithm SHA256 -LiteralPath $filePath).Hash.ToLowerInvariant()
    if ($actualHash -ne [string]$record.sha256) {
        throw "SHA-256 mismatch for $($record.name). Do not use this backup."
    }
}

$databaseRecord = $manifest.files | Where-Object { $_.name -eq "database.dump" } | Select-Object -First 1
if (-not $databaseRecord) {
    throw "database.dump is missing from the manifest."
}

$dockerInfo = & docker info --format '{{.ServerVersion}}' 2>$null
if ($LASTEXITCODE -ne 0 -or -not $dockerInfo) {
    throw "Docker Engine is unavailable. SHA-256 checks passed, but pg_restore validation cannot run."
}
$running = & docker inspect --format '{{.State.Running}}' $ContainerName 2>$null
if ($LASTEXITCODE -ne 0 -or $running -ne "true") {
    throw "PostgreSQL container '$ContainerName' is not running. SHA-256 checks passed, but pg_restore validation cannot run."
}

$tempName = "gurps-easy-verify-" + [guid]::NewGuid().ToString("N")
$tempPath = "/tmp/$tempName"
try {
    & docker exec $ContainerName mkdir -p $tempPath | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not create temporary validation directory in PostgreSQL container." }
    & docker cp (Join-Path $directory "database.dump") "$($ContainerName):$tempPath/database.dump" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Could not copy database archive into PostgreSQL container." }
    & docker exec $ContainerName pg_restore --list "$tempPath/database.dump" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "pg_restore could not read the database archive." }
}
finally {
    & docker exec $ContainerName rm -rf $tempPath 2>$null | Out-Null
}

Write-Host "BACKUP VERIFIED"
Write-Host "Directory: $directory"
Write-Host "SHA-256 and file sizes: PASS"
Write-Host "pg_restore archive structure: PASS"
Write-Host "This verifies archive readability only; a full restore drill is still required."
