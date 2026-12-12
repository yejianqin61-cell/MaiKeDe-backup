$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\t2.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'=== PG PORT ===' | Add-Content $out -Encoding utf8
$t = Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue
"pgReachable=$t" | Add-Content $out -Encoding utf8
'=== NODE ===' | Add-Content $out -Encoding utf8
(node --version) 2>&1 | Add-Content $out -Encoding utf8
'done node' | Add-Content $out -Encoding utf8
'=== XLSX LIBS in backend node_modules ===' | Add-Content $out -Encoding utf8
foreach ($p in @('exceljs','xlsx','node-xlsx','read-excel-file','sheetjs')) {
  $exists = Test-Path ("C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\" + $p)
  "$p=$exists" | Add-Content $out -Encoding utf8
}
'=== PYTHON ===' | Add-Content $out -Encoding utf8
$py = 'C:\Users\USER\AppData\Local\Programs\Python\Python311\python.exe'
if (Test-Path $py) {
  (& $py --version) 2>&1 | Add-Content $out -Encoding utf8
  (& $py -c "import openpyxl,sys;print('openpyxl',openpyxl.__version__)") 2>&1 | Add-Content $out -Encoding utf8
} else { 'python311 missing' | Add-Content $out -Encoding utf8 }
$py2 = 'D:\Anaconda\python.exe'
if (Test-Path $py2) {
  (& $py2 --version) 2>&1 | Add-Content $out -Encoding utf8
  (& $py2 -c "import openpyxl,sys;print('openpyxl',openpyxl.__version__)") 2>&1 | Add-Content $out -Encoding utf8
} else { 'anaconda missing' | Add-Content $out -Encoding utf8 }
'=== BACKEND node_modules present ===' | Add-Content $out -Encoding utf8
"backendNm=$(Test-Path 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules')" | Add-Content $out -Encoding utf8
"medusaCli=$(Test-Path 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\.bin\medusa.cmd')" | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
