$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p17.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- docker start maikede-pg ---' | Add-Content $out -Encoding utf8
docker start maikede-pg 2>&1 | Add-Content $out -Encoding utf8
"rc=$LASTEXITCODE" | Add-Content $out -Encoding utf8
Start-Sleep -Seconds 6
'--- ps ---' | Add-Content $out -Encoding utf8
docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}' 2>&1 | Add-Content $out -Encoding utf8
'--- pg 55435 ---' | Add-Content $out -Encoding utf8
try { $t = Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue; "pg55435=$t" | Add-Content $out -Encoding utf8 } catch { "err" | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8