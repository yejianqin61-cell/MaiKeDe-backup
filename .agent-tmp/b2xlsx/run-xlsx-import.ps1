$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'run-xlsx-import.txt'
$log = Join-Path $scratch 'run-xlsx-import.stdio.txt'
if (Test-Path $log) { Remove-Item $log -Force }
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

# A fresh workbook with new handles, so the create path itself is exercised.
$py = 'C:\Users\USER\AppData\Local\Programs\Python\Python311\python.exe'
$mk = Join-Path $scratch 'make_xlsx_fresh.py'
$code = @'
import csv, json, os
import openpyxl
d = r"C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx"
hdr = ["Product Handle","Product Title","Product Description","Product Status","Product Metadata","Product Category 1","Product Category 2","Variant Title","Variant SKU","Variant Option 1 Name","Variant Option 1 Value","Variant Price USD"]
rows = []
for h, t, tz, p, pre in [("maikede-b2x-ember-coat","Ember Sample Coat","余烬样品外套","41.00","MKD-B2X-EMB"),
                         ("maikede-b2x-slate-shirt","Slate Sample Shirt","石板样品衬衫","27.25","MKD-B2X-SLT")]:
    meta = {"title_en": t, "title_zh": tz, "description_en": "Sample product for the Excel import acceptance.", "description_zh": "Excel 导入验收用样品商品。"}
    for s in ("M","L"):
        rows.append([h, t, "Sample product for the Excel import acceptance.", "published", json.dumps(meta, ensure_ascii=False), "{{category:Workwear}}", "{{category:Jackets}}", f"{t} {s}", f"{pre}-{s}", "Size", s, p])
wb = openpyxl.Workbook(); ws = wb.active; ws.title = "Products"
ws.append(hdr)
for r in rows: ws.append(r)
path = os.path.join(d, "xlsx-fresh-products.xlsx")
wb.save(path)
print("saved", path, os.path.getsize(path))
'@
Set-Content -Path $mk -Value $code -Encoding utf8
'--- build fresh xlsx ---' | Add-Content $out -Encoding utf8
$env:PYTHONIOENCODING='utf-8'
(& $py $mk) 2>&1 | Add-Content $out -Encoding utf8
"pythonRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8

'--- call backend script with .xlsx as B2_CSV_FILE ---' | Add-Content $out -Encoding utf8
$env:B2_CSV_FILE = Join-Path $scratch 'xlsx-fresh-products.xlsx'
$env:B2_CSV_EXPORT = Join-Path $scratch 'export-from-xlsx.csv'
"B2_CSV_FILE=$env:B2_CSV_FILE" | Add-Content $out -Encoding utf8
$cmd = "npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory (Join-Path $root 'maikede-backend\apps\backend') -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(600000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT after 600s' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }

'--- log lines of interest ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) {
  Get-Content $log | Where-Object { $_ -match 'B2 import|B2_SUMMARY|B2 summary|Error|error|EACCES|Unexpected|invalid' } | Select-Object -First 25 | Add-Content $out -Encoding utf8
  '--- tail 12 ---' | Add-Content $out -Encoding utf8
  Get-Content $log -Tail 12 | Add-Content $out -Encoding utf8
} else { 'no log' | Add-Content $out -Encoding utf8 }

'--- did DB get the new handles? (direct query via next script) ---' | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
