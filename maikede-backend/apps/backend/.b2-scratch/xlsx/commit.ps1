$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$log = Join-Path $app '.b2-scratch\xlsx\commit.log'
Set-Content -Path $log -Value "=== commit $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $repo

# the workbook already lives in fixtures; drop the duplicate evidence copy
Remove-Item (Join-Path $ev 'b2-products-import.xlsx') -ErrorAction SilentlyContinue

Log "--- status before add"
$o = (& git status --porcelain 2>&1); Log ($o -join "`n")

$paths = @(
  'maikede-backend/apps/backend/src/scripts/b2-csv-import-export.ts',
  'maikede-backend/apps/backend/src/scripts/lib/xlsx-to-csv.ts',
  'docs/tasks/phase-b2/fixtures/b2-products-import.xlsx',
  'docs/tasks/phase-b2/fixtures/b2-attribute-template.csv',
  'docs/tasks/phase-b2/attribute-template.md',
  'docs/tasks/phase-b2/excel-import-run.md',
  'docs/tasks/phase-b2/excel-import-acceptance.md',
  'docs/tasks/phase-b2/evidence/b2xl'
)
$o = (& git add -- $paths 2>&1); Log ("add exit=" + $LASTEXITCODE); Log ($o -join "`n")

Log "--- staged"
$o = (& git diff --cached --name-status 2>&1); Log ($o -join "`n")
$o = (& git diff --cached --numstat 2>&1); Log ($o -join "`n")

$message = @'
feat(catalog): import B2 product workbooks from .xlsx

- add a dependency-free .xlsx reader (OpenXML zip via node:zlib) that turns the
  first worksheet with a Product Handle header into the native template CSV
- let the B2 import script accept .xlsx directly and derive its assertions from
  the input, so the fixture and the attribute template both run unchanged
- add the Excel-made bilingual sample workbook, the editable attribute template
  and the run record with dev-database evidence
- emit LF rows: CRLF input made the native parser store "usd\r" as price currency
'@

$o = (& git commit -m $message 2>&1); Log ("commit exit=" + $LASTEXITCODE); Log ($o -join "`n")

Log "--- after commit"
$o = (& git log -2 --oneline 2>&1); Log ($o -join "`n")
$o = (& git show --stat --oneline HEAD 2>&1); Log ($o -join "`n")
$o = (& git status --porcelain 2>&1); Log ("status after:"); Log ($o -join "`n")
Log "=== END commit ==="
