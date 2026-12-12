$ErrorActionPreference = "Stop"
$root = "C:\Users\USER\Desktop\MaikeDe"
$work = Join-Path $root ".b2crlf-fix"
$backend = Join-Path $root "maikede-backend\apps\backend"
$source = Join-Path $root "docs\tasks\phase-b2\evidence\b2xc\fixtures\b2xc-crlf.csv"
$fixture = Join-Path $work "b2crlf-fix.csv"
$csv = [System.IO.File]::ReadAllText($source)
$csv = $csv.Replace("maikede-b2xc-crlf-coat", "maikede-b2crlf-fix-coat").Replace("MKD-B2XC-CRL-", "MKD-B2CRLF-FIX-")
[System.IO.File]::WriteAllText($fixture, $csv, [System.Text.UTF8Encoding]::new($true))
Set-Location $backend
$env:B2_CSV_FILE = $fixture
$env:B2_CSV_EXPORT = Join-Path $work "b2crlf-fix-export.csv"
& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts *> (Join-Path $work "02-import.log")
$first = $LASTEXITCODE
if ($first -ne 0) { throw "first import exit $first" }
& npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts *> (Join-Path $work "03-repeat.log")
$second = $LASTEXITCODE
if ($second -ne 0) { throw "repeat import exit $second" }
$env:READBACK_HANDLES = "maikede-b2crlf-fix-coat"
$env:READBACK_OUT = Join-Path $work "04-db.json"
& npm exec -- medusa exec ../../../docs/tasks/phase-b2/evidence/b2xc/tools/readback.ts *> (Join-Path $work "04-db.log")
$third = $LASTEXITCODE
if ($third -ne 0) { throw "readback exit $third" }
Write-Output "first=$first repeat=$second readback=$third"
