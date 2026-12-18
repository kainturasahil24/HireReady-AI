<#
.SYNOPSIS
    Creates a verified, timestamped backup of the HireReady development database.

.DESCRIPTION
    Reads DATABASE_URL from the process environment or a local .env file,
    runs pg_dump in custom format, verifies the result with pg_restore --list,
    and removes development backups older than the retention window.

    This script never restores a database. It never prints secrets.
#>

[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

# --- Configuration (no secrets here) ---
$PgBin = if ($env:PG_BIN) { $env:PG_BIN } else { "C:\Program Files\PostgreSQL\19\bin" }
$BackupDir = if ($env:BACKUP_DIR) { $env:BACKUP_DIR } else { "D:\db-backups" }
$RetentionDays = if ($env:BACKUP_RETENTION_DAYS) { [int]$env:BACKUP_RETENTION_DAYS } else { 14 }
$BackupPrefix = "hireready-dev-"
$LogFile = Join-Path $BackupDir "backup.log"

function Write-Log {
    param([string]$Level, [string]$Message)
    $timestamp = (Get-Date).ToString("yyyy-MM-dd HH:mm:ss")
    $line = "$timestamp | $Level | $Message"
    if (-not (Test-Path $BackupDir)) {
        New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    }
    Add-Content -Path $LogFile -Value $line
}

function Get-DatabaseUrl {
    if ($env:DATABASE_URL) {
        return $env:DATABASE_URL
    }

    $envFile = Join-Path (Split-Path -Parent $PSScriptRoot) ".env"
    if (-not (Test-Path $envFile)) {
        $envFile = Join-Path (Get-Location) ".env"
    }
    if (-not (Test-Path $envFile)) {
        return $null
    }

    foreach ($line in Get-Content -Path $envFile) {
        $trimmed = $line.Trim()
        if ($trimmed -eq "" -or $trimmed.StartsWith("#")) { continue }
        if ($trimmed -match "^DATABASE_URL\s*=\s*(.*)$") {
            $value = $Matches[1].Trim()
            if ($value.StartsWith('"') -and $value.EndsWith('"')) {
                $value = $value.Substring(1, $value.Length - 2)
            } elseif ($value.StartsWith("'") -and $value.EndsWith("'")) {
                $value = $value.Substring(1, $value.Length - 2)
            }
            return $value
        }
    }
    return $null
}

function Set-PgEnvironment {
    param([string]$DatabaseUrl)
    # Parse the connection string into PG* variables so the password is not
    # passed on the command line.
    $uri = [System.Uri]$DatabaseUrl
    $env:PGHOST = $uri.Host
    if ($uri.Port -gt 0) { $env:PGPORT = $uri.Port.ToString() } else { $env:PGPORT = "5432" }
    $env:PGDATABASE = [System.Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart("/"))
    if ($uri.UserInfo -ne "") {
        $parts = $uri.UserInfo.Split(":", 2)
        $env:PGUSER = [System.Uri]::UnescapeDataString($parts[0])
        if ($parts.Length -gt 1) {
            $env:PGPASSWORD = [System.Uri]::UnescapeDataString($parts[1])
        }
    }
    # sslmode from query string, if present
    if ($uri.Query) {
        foreach ($pair in $uri.Query.TrimStart("?").Split("&")) {
            if ($pair -match "^sslmode=(.+)$") {
                $env:PGSSLMODE = [System.Uri]::UnescapeDataString($Matches[1])
            }
        }
    }
    if (-not $env:PGSSLMODE) {
        $env:PGSSLMODE = "prefer"
    }
}

try {
    $databaseUrl = Get-DatabaseUrl
    if (-not $databaseUrl) {
        Write-Log "ERROR" "DATABASE_URL is not set. Backup aborted."
        exit 1
    }

    $pgDump = Join-Path $PgBin "pg_dump.exe"
    $pgRestore = Join-Path $PgBin "pg_restore.exe"
    if (-not (Test-Path $pgDump)) {
        Write-Log "ERROR" "pg_dump.exe not found at $PgBin. Backup aborted."
        exit 1
    }
    if (-not (Test-Path $pgRestore)) {
        Write-Log "ERROR" "pg_restore.exe not found at $PgBin. Backup aborted."
        exit 1
    }

    if (-not (Test-Path $BackupDir)) {
        New-Item -ItemType Directory -Path $BackupDir -Force | Out-Null
    }

    Set-PgEnvironment -DatabaseUrl $databaseUrl

    $timestamp = (Get-Date).ToString("yyyyMMdd-HHmmss")
    $fileName = "$BackupPrefix$timestamp.dump"
    $filePath = Join-Path $BackupDir $fileName

    # --- Create backup ---
    & $pgDump --format=custom --file="$filePath" 2>$null
    $dumpExit = $LASTEXITCODE
    if ($dumpExit -ne 0 -or -not (Test-Path $filePath)) {
        if (Test-Path $filePath) { Remove-Item -Path $filePath -Force }
        Write-Log "ERROR" "pg_dump failed (exit $dumpExit). Backup not created."
        exit 1
    }

    # --- Verify backup ---
    & $pgRestore --list "$filePath" *> $null
    $verifyExit = $LASTEXITCODE
    if ($verifyExit -ne 0) {
        Remove-Item -Path $filePath -Force
        Write-Log "ERROR" "Backup verification failed (exit $verifyExit). File removed."
        exit 1
    }

    $size = (Get-Item $filePath).Length
    Write-Log "OK" "$fileName created and verified ($size bytes)."

    # --- Retention cleanup (only after a successful, verified backup) ---
    $cutoff = (Get-Date).AddDays(-$RetentionDays)
    Get-ChildItem -Path $BackupDir -Filter "$BackupPrefix*.dump" -File |
        Where-Object { $_.LastWriteTime -lt $cutoff } |
        ForEach-Object {
            Remove-Item -Path $_.FullName -Force
            Write-Log "INFO" "Removed old backup $($_.Name)."
        }

    exit 0
} catch {
            Write-Log "ERROR" "Backup failed unexpectedly (error type: $($_.Exception.GetType().Name))."
    exit 1
} finally {
    # Clear secrets from the process environment.
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
