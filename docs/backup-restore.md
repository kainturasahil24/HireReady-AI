# PostgreSQL Backup and Restore Runbook

Use this runbook for the isolated HireReady AI test database only. Never run destructive commands against a production database.

## Environment variables

Set these in your shell without storing real values in source control:

```powershell
$env:PGHOST = "localhost"
$env:PGPORT = "5432"
$env:PGUSER = "postgres"
$env:PGDATABASE = "hireready_test"
$env:PGPASSWORD = "<password>"
```

Use a separate empty database for every restore test. Do not restore into `hireready_test`.

## Create a backup

```powershell
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$backupFile = "hireready_test-$timestamp.dump"
pg_dump --format=custom --file=$backupFile --dbname=$env:PGDATABASE
```

Verify that the backup file exists and has a size greater than zero:

```powershell
Get-Item $backupFile
```

## Restore into a separate test database

```powershell
$restoreDb = "hireready_restore_test"
psql -d postgres -c "DROP DATABASE IF EXISTS $restoreDb;"
psql -d postgres -c "CREATE DATABASE $restoreDb;"
pg_restore --dbname=$restoreDb --clean --if-exists $backupFile
```

## Verify migration status

```powershell
$env:PGDATABASE = $restoreDb
npm run db:migrate:status
```

The command should report that the database schema is up to date.

## Verify important tables and indexes

```powershell
psql -d $restoreDb -c "SELECT to_regclass('public.\"OperationLock\"');"
psql -d $restoreDb -c "SELECT indexname FROM pg_indexes WHERE tablename = 'AcceptedResumeChange';"
psql -d $restoreDb -c "SELECT COUNT(*) FROM \"OperationLock\";"
```

Confirm that the accepted resume change unique index exists:

```text
AcceptedResumeChange_userId_identityHash_key
```

## Clean expired operation locks

Expired locks can be removed only after confirming that no active process still owns them:

```powershell
psql -d $restoreDb -c "DELETE FROM \"OperationLock\" WHERE \"expiresAt\" <= NOW();"
```

For production-like maintenance, first verify the count of expired rows and take a fresh backup before deleting.

## Recovery precautions

- Take a fresh backup before any destructive maintenance.
- Restore only into an empty, separate database.
- Verify migration status before returning the database to service.
- Do not store passwords, API keys, JWT secrets, or database credentials in documentation.
- Do not run cleanup or restore commands against a production database.
