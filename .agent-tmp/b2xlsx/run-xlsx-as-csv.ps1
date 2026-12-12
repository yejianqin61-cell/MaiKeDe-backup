$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$app = Join-Path $root 'maikede-backend\apps\backend'
$out = Join-Path $scratch 'run-xlsx-as-csv.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$env:PYTHONIOENCODING='utf-8'
$py = 'C:\Users\USER\AppData\Local\Programs\Python\Python311\python.exe'

# 1. Same workbook cells -> CSV (decode step only), so content is provably identical.
$conv = Join-Path $scratch 'convert_xlsx_to_csv.py'
$code = @'
import csv, openpyxl, os
d = r"C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx"
src = os.path.join(d, "xlsx-fresh-products.xlsx")
dst = os.path.join(d, "xlsx-fresh-products.converted.csv")
wb = openpyxl.load_workbook(src, data_only=True)
ws = wb["Products"]
rows = list(ws.iter_rows(values_only=True))
with open(dst, "w", encoding="utf-8", newline="") as fh:
    w = csv.writer(fh)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
print("converted rows:", len(rows) - 1, "->", dst)
'@
Set-Content -Path $conv -Value $code -Encoding utf8
'--- decode workbook to CSV (no data change) ---' | Add-Content $out -Encoding utf8
(& $py $conv) 2>&1 | Add-Content $out -Encoding utf8

function Invoke-B2([string]$csvFile, [string]$exportFile, [string]$tag) {
  $log = Join-Path $scratch ("run-$tag.stdio.txt")
  if (Test-Path $log) { Remove-Item $log -Force }
  $env:B2_CSV_FILE = $csvFile
  $env:B2_CSV_EXPORT = $exportFile
  $cmd = "npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts > `"$log`" 2>&1"
  "cmd[$tag]=$cmd" | Out-File -FilePath $out -Encoding utf8 -Append
  $p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory $app -PassThru -WindowStyle Hidden
  $null = $p.WaitForExit(600000)
  "EXITCODE[$tag]=$($p.ExitCode)" | Out-File -FilePath $out -Encoding utf8 -Append
  if (Test-Path $log) {
    Get-Content $log | Where-Object { $_ -match 'B2 import|B2_SUMMARY' } | Out-File -FilePath $out -Encoding utf8 -Append
  }
}

'--- run A: converted-from-xlsx CSV, first import (expect created=2) ---' | Add-Content $out -Encoding utf8
Invoke-B2 (Join-Path $scratch 'xlsx-fresh-products.converted.csv') (Join-Path $scratch 'export-from-xlsx-fresh.csv') 'A'

'--- run B: same CSV again in a NEW process (expect created=0, skipped=2) ---' | Add-Content $out -Encoding utf8
Invoke-B2 (Join-Path $scratch 'xlsx-fresh-products.converted.csv') (Join-Path $scratch 'export-from-xlsx-fresh-2.csv') 'B'
'=== done ===' | Add-Content $out -Encoding utf8
