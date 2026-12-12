$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$app = Join-Path $root 'maikede-backend\apps\backend'
$out = Join-Path $scratch 'final-db.txt'
$log = Join-Path $scratch 'final-db.stdio.txt'
if (Test-Path $log) { Remove-Item $log -Force }
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$env:B2X_DB_OUT = Join-Path $scratch 'db-check-final.json'
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', ("npm exec -- medusa exec ./.b2xlsx-accept/check-b2x-db.ts > `"$log`" 2>&1") -WorkingDirectory $app -PassThru -WindowStyle Hidden
$null = $p.WaitForExit(600000)
"EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8
Get-Content $log | Where-Object { $_ -match 'B2X_DB' } | Add-Content $out -Encoding utf8
'--- xlsx run log: exact failure line ---' | Add-Content $out -Encoding utf8
$xl = Join-Path $scratch 'run-xlsx-import.stdio.txt'
Get-Content $xl | Where-Object { $_ -match 'Error running script|invalid_data|B2 import' } | Select-Object -First 5 | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
