$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p10.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- listening 9100/8000/8001/3000 ---' | Add-Content $out -Encoding utf8
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 9100,8000,8001,3000,9000 } | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort) pid=$($_.OwningProcess)" } | Add-Content $out -Encoding utf8
'--- http 9100 health ---' | Add-Content $out -Encoding utf8
try { $r = Invoke-WebRequest -Uri 'http://localhost:9100/health' -UseBasicParsing -TimeoutSec 8; "health status=$($r.StatusCode) body=$($r.Content)" | Add-Content $out -Encoding utf8 } catch { "health ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- http 8000 ---' | Add-Content $out -Encoding utf8
try { $r = Invoke-WebRequest -Uri 'http://localhost:8000/' -UseBasicParsing -TimeoutSec 8; "8000 status=$($r.StatusCode) len=$($r.Content.Length)" | Add-Content $out -Encoding utf8 } catch { "8000 ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- http 8001 ---' | Add-Content $out -Encoding utf8
try { $r = Invoke-WebRequest -Uri 'http://localhost:8001/' -UseBasicParsing -TimeoutSec 8; "8001 status=$($r.StatusCode) len=$($r.Content.Length)" | Add-Content $out -Encoding utf8 } catch { "8001 ERR: $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- node processes ---' | Add-Content $out -Encoding utf8
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object { "pid=$($_.ProcessId) cmd=$($_.CommandLine)" } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8