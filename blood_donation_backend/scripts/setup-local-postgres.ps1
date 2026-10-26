$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$postgresRoot = Join-Path $env:LOCALAPPDATA "DonorMate\postgresql"
$postgresHome = Join-Path $postgresRoot "pgsql"
$dataDirectory = Join-Path $postgresRoot "data"
$archive = Join-Path $postgresRoot "postgresql-17.11-binaries.zip"
$localEnvironment = Join-Path $PSScriptRoot "..\.env.pg.local"
$passwordFile = Join-Path $env:TEMP "donor-mate-pg-init-$([guid]::NewGuid().ToString('N')).txt"
$downloadUrl = "https://sbp.enterprisedb.com/getfile.jsp?fileid=1260616"

if (Test-Path $localEnvironment) {
  throw "Refusing to overwrite the existing local API environment file '$localEnvironment'."
}

New-Item -ItemType Directory -Force -Path $postgresRoot | Out-Null
if (-not (Test-Path (Join-Path $postgresHome "bin\pg_ctl.exe"))) {
  if (-not (Test-Path $archive)) {
    & curl.exe --location --fail --retry 3 --output $archive $downloadUrl
    if ($LASTEXITCODE -ne 0) {
      throw "The official PostgreSQL binary archive could not be downloaded."
    }
  }
  & tar.exe -xf $archive -C $postgresRoot
  if ($LASTEXITCODE -ne 0) {
    throw "The PostgreSQL binary archive could not be extracted."
  }
}

$initdb = Join-Path $postgresHome "bin\initdb.exe"
$createdb = Join-Path $postgresHome "bin\createdb.exe"
if (-not (Test-Path $initdb) -or -not (Test-Path $createdb)) {
  throw "The PostgreSQL archive did not contain the expected server binaries."
}

$randomGenerator = [Security.Cryptography.RandomNumberGenerator]::Create()
$databaseBytes = New-Object byte[] 32
$sessionBytes = New-Object byte[] 48
$randomGenerator.GetBytes($databaseBytes)
$randomGenerator.GetBytes($sessionBytes)
$randomGenerator.Dispose()
$databasePassword = [BitConverter]::ToString($databaseBytes).Replace("-", "").ToLowerInvariant()
$sessionSecret = [Convert]::ToBase64String($sessionBytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
[System.IO.File]::WriteAllText($passwordFile, $databasePassword, [System.Text.Encoding]::ASCII)

try {
  if (-not (Test-Path (Join-Path $dataDirectory "PG_VERSION"))) {
    & $initdb --username=postgres "--pgdata=$dataDirectory" "--pwfile=$passwordFile" `
      --auth-local=scram-sha-256 --auth-host=scram-sha-256 --encoding=UTF8 --locale=C
    if ($LASTEXITCODE -ne 0) {
      throw "PostgreSQL database initialization failed."
    }
  }

  $environmentContent = @(
    "DATABASE_URL=postgresql://postgres:$databasePassword@127.0.0.1:5433/donor_mate_local?sslmode=disable"
    "SESSION_SECRET=$sessionSecret"
    "WEB_ORIGINS=http://localhost:3001"
    "ADMIN_EMAILS=local-admin@example.in"
    "RUN_DB_WORKFLOW_TESTS=true"
  ) -join "`n"
  [System.IO.File]::WriteAllText($localEnvironment, "$environmentContent`n", [System.Text.UTF8Encoding]::new($false))

  & (Join-Path $PSScriptRoot "local-postgres.ps1") Start
  $env:PGPASSWORD = $databasePassword
  & $createdb --host=127.0.0.1 --port=5433 --username=postgres donor_mate_local
  if ($LASTEXITCODE -ne 0) {
    throw "The local donor_mate_local database could not be created."
  }
} catch {
  if (-not (Test-Path $localEnvironment)) {
    throw
  }
  Remove-Item -LiteralPath $localEnvironment -Force
  throw
} finally {
  Remove-Item -LiteralPath $passwordFile -Force -ErrorAction SilentlyContinue
  Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

Write-Output "Local PostgreSQL 17 is initialized for Donor Mate on 127.0.0.1:5433."
Write-Output "Generated local API credentials are stored in the ignored backend .env.pg.local file."
