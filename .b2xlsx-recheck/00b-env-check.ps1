$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$outDir = Join-Path $root ".b2xlsx-recheck"
$log = Join-Path $outDir "02-run-log.txt"
function Log($s) { Add-Content -Path $log -Value $s -Encoding UTF8 }
Log "== env keys used by b2-csv-import-export.ts =="
$env.keys = @()
$env.keys = (Get-ChildItem env: | Where-Object { $_.Name -like "B2_*" } | ForEach-Object { $_.Name }) -join ","
Log ("B2_* env: " + $env.keys)
Get-Content (Join-Path $root "docs\tasks\phase-b2\excel-import-acceptance.md") -Encoding UTF8 | Select-String -Pattern "attribute|模板" | Select-Object -First 5 | ForEach-Object { Log $_.Line }
$tpl = Join-Path $root "docs\tasks\phase-b2\fixtures\b2-attribute-template.csv"
Log "== template head =="
Log ((Get-Content $tpl -Encoding UTF8 | Select-Object -First 6) -join "`n")
Log "DONE"
