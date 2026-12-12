$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.b2-scratch\xlsx\probe1.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null
Set-Content -Path $log -Value "=== probe1 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location 'C:\Users\USER\Desktop\MaikeDe'
Log "--- branch"
$o = (& git rev-parse --abbrev-ref HEAD 2>&1); Log ($o -join "`n")
Log "--- log -4"
$o = (& git log -4 --oneline 2>&1); Log ($o -join "`n")
Log "--- status porcelain"
$o = (& git status --porcelain 2>&1); Log ($o -join "`n")
Log "--- node/npm"
$o = (& node -v 2>&1); Log ("node " + ($o -join "`n"))
$o = (& npm -v 2>&1); Log ("npm " + ($o -join "`n"))
Log "--- xlsx libraries in node_modules"
foreach ($p in @('exceljs','xlsx','node-xlsx','read-excel-file','sheetjs','jszip')) {
  Log ("$p exists=" + (Test-Path "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\$p"))
}
Log "--- b2x fixtures from test side"
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2x\fixtures' -ErrorAction SilentlyContinue |
  ForEach-Object { Log ("fixture: " + $_.Name + " " + $_.Length + " bytes") }
Log "--- phase-b2 fixtures"
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures' -ErrorAction SilentlyContinue |
  ForEach-Object { Log ("fixture: " + $_.Name + " " + $_.Length + " bytes") }
Log "--- current import csv header"
$csv = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-products-import.csv'
if (Test-Path $csv) { Log ((Get-Content $csv -TotalCount 1) -join "`n") }
Log "--- core-flows dist files mentioning Product Handle"
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows\dist' -Recurse -Filter *.js -ErrorAction SilentlyContinue |
  Select-String -Pattern 'Product Handle' -List |
  ForEach-Object { Log ("match: " + $_.Path) }
Log "=== END probe1 exit=0 ==="
