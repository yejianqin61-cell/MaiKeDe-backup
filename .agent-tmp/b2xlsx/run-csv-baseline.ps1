$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'run-csv-baseline.txt'
$log = Join-Path $scratch 'run-csv-baseline.stdio.txt'
if (Test-Path $log) { Remove-Item $log -Force }
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8

$env:B2_CSV_FILE = Join-Path $scratch 'xlsx-accept-products.csv'
$env:B2_CSV_EXPORT = Join-Path $scratch 'export-from-csv.csv'
"B2_CSV_FILE=$env:B2_CSV_FILE" | Add-Content $out -Encoding utf8
"B2_CSV_EXPORT=$env:B2_CSV_EXPORT" | Add-Content $out -Encoding utf8

$cmd = "npm exec -- medusa exec ./src/scripts/b2-csv-import-export.ts > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory (Join-Path $root 'maikede-backend\apps\backend') -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(600000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT after 600s' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }

'--- B2_SUMMARY / import lines ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) {
  Get-Content $log | Where-Object { $_ -match 'B2 import|B2_SUMMARY|B2 summary|Error|error' } | Add-Content $out -Encoding utf8
  '--- tail 15 ---' | Add-Content $out -Encoding utf8
  Get-Content $log -Tail 15 | Add-Content $out -Encoding utf8
} else { 'no log' | Add-Content $out -Encoding utf8 }

'--- export file ---' | Add-Content $out -Encoding utf8
$exp = Join-Path $scratch 'export-from-csv.csv'
if (Test-Path $exp) { "bytes=$((Get-Item $exp).Length)" | Add-Content $out -Encoding utf8; (Get-Content $exp -Encoding utf8).Count | ForEach-Object { "lines=$_" } | Add-Content $out -Encoding utf8 } else { 'export missing' | Add-Content $out -Encoding utf8 }
'=== done ===' | Add-Content $out -Encoding utf8
