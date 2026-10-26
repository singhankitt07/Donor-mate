param(
  [Parameter(Mandatory = $true)]
  [ValidateSet("Start", "Stop", "Status")]
  [string]$Action
)

$ErrorActionPreference = "Stop"
$postgresHome = if ($env:DONOR_MATE_POSTGRES_HOME) {
  $env:DONOR_MATE_POSTGRES_HOME
} else {
  Join-Path $env:LOCALAPPDATA "DonorMate\postgresql\pgsql"
}
$postgresRoot = Split-Path $postgresHome -Parent
$dataDirectory = Join-Path $postgresRoot "data"
$logFile = Join-Path $postgresRoot "postgres.log"
$pgCtl = Join-Path $postgresHome "bin\pg_ctl.exe"

if (-not (Test-Path $pgCtl)) {
  throw "PostgreSQL is not installed at '$postgresHome'. Follow the local PostgreSQL setup in README.md."
}

if ($Action -eq "Status") {
  & $pgCtl status -D $dataDirectory
  if ($LASTEXITCODE -ne 0) {
    throw "The local PostgreSQL server is not running."
  }
  return
}

if ($Action -eq "Start") {
  if (-not (Test-Path (Join-Path $dataDirectory "PG_VERSION"))) {
    throw "The local PostgreSQL data directory is not initialized. Follow the setup in README.md."
  }
  & $pgCtl start -D $dataDirectory -l $logFile -o "-h 127.0.0.1 -p 5433" -w
  if ($LASTEXITCODE -ne 0) {
    throw "PostgreSQL failed to start. Check '$logFile' for details."
  }
  return
}

& $pgCtl stop -D $dataDirectory -m fast -w
if ($LASTEXITCODE -ne 0) {
  throw "PostgreSQL failed to stop cleanly."
}
