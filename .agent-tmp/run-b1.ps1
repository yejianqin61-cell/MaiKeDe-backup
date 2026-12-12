$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\run-b1.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$tmp = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp'
$log = Join-Path $tmp 'playwright-b1.log'
if (Test-Path $log) { Remove-Item $log -Force }
$env:CI = ''
$cmd = "npx playwright test --grep-invert `"Manual Payment`" > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-e2e' -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(900000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT after 900s' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
'--- playwright log ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) { Get-Content $log | Add-Content $out -Encoding utf8 } else { 'no log' | Add-Content $out -Encoding utf8 }
'--- evidence files ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b1' -Recurse -File | ForEach-Object { "$($_.FullName) $($_.Length)" } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8