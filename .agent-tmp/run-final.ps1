$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\run-final.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$log = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\playwright-final.log'
if (Test-Path $log) { Remove-Item $log -Force }
$cmd = "npx playwright test --grep-invert `"Manual Payment`" > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-e2e' -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(900000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
'--- log ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) { Get-Content $log | Add-Content $out -Encoding utf8 } else { 'no log' | Add-Content $out -Encoding utf8 }
'--- evidence ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b1\evidence' -File | ForEach-Object { "$($_.Name) $($_.Length) $($_.LastWriteTime.ToString('HH:mm:ss'))" } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8