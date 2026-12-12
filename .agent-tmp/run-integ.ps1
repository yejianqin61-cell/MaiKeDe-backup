$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\run-integ.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$log = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\integ.log'
if (Test-Path $log) { Remove-Item $log -Force }
$cmd = "npm run test:integration:http > `"$log`" 2>&1"
"cmd=$cmd" | Add-Content $out -Encoding utf8
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', $cmd -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend' -PassThru -WindowStyle Hidden
$done = $p.WaitForExit(900000)
if ($done) { "EXITCODE=$($p.ExitCode)" | Add-Content $out -Encoding utf8 } else { 'TIMEOUT after 900s' | Add-Content $out -Encoding utf8; try { $p.Kill() } catch {} }
'--- integ log tail 60 ---' | Add-Content $out -Encoding utf8
if (Test-Path $log) { Get-Content $log -Tail 60 | Add-Content $out -Encoding utf8 } else { 'no log' | Add-Content $out -Encoding utf8 }
'--- image sizes ---' | Add-Content $out -Encoding utf8
Add-Type -AssemblyName System.Drawing
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b1\evidence' -File | ForEach-Object {
  try {
    $img = [System.Drawing.Image]::FromFile($_.FullName)
    "$($_.Name) $($img.Width)x$($img.Height)"
    $img.Dispose()
  } catch { "$($_.Name) unreadable: $($_.Exception.Message)" }
} | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8