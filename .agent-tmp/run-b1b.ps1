$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\run-b1b.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$log = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\playwright-b1b.log'
if (Test-Path $log) { Remove-Item $log -Force }
$cmd = "npx playwright test order-regression > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-e2e' -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(600000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
'--- log ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) { Get-Content $log | Add-Content $out -Encoding utf8 } else { 'no log' | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8