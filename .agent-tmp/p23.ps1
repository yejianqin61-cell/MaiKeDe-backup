$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p23.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
Set-Location 'C:\Users\USER\Desktop\MaikeDe'
'--- dsh smoke: list files in maikede-e2e/tests ---' | Add-Content $out -Encoding utf8
$task = 'List the files in C:\Users\USER\Desktop\MaikeDe\maikede-e2e\tests and print their names, then stop.'
$log = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\dsh-smoke.log'
$cmd = "dsh --profile headless --permission-mode workspace-write --approval-policy never `"$task`" > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe' -PassThru -WindowStyle Hidden
$finished = $p.WaitForExit(180000)
if ($finished) { "dsh exited rc=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { "dsh still running after 180s; killing" | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
'--- log ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) { Get-Content $log -Tail 60 | Add-Content $out -Encoding utf8 } else { 'no log' | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8