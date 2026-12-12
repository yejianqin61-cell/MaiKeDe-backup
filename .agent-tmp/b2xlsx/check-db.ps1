$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$scratch = Join-Path $root '.agent-tmp\b2xlsx'
$out = Join-Path $scratch 'check-db.txt'
$log = Join-Path $scratch 'check-db.stdio.txt'
if (Test-Path $log) { Remove-Item $log -Force }
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$env:B2X_DB_OUT = Join-Path $root 'maikede-backend\apps\backend\.b2xlsx-accept\db-check.json'
$cmd = "npm exec -- medusa exec ./.b2xlsx-accept/check-b2x-db.ts > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory (Join-Path $root 'maikede-backend\apps\backend') -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(600000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
if (Test-Path $log) { Get-Content $log | Where-Object { $_ -match 'B2X_DB|Error' } | Add-Content $out -Encoding utf8 }
'=== done ===' | Add-Content $out -Encoding utf8
