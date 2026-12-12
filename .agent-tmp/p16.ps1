$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p16.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- all containers ---' | Add-Content $out -Encoding utf8
docker ps -a --format '{{.Names}} | {{.Image}} | {{.Status}} | {{.Ports}}' 2>&1 | Add-Content $out -Encoding utf8
'--- pg 55435 ---' | Add-Content $out -Encoding utf8
try { $t = Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue; "pg55435=$t" | Add-Content $out -Encoding utf8 } catch { "err" | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8