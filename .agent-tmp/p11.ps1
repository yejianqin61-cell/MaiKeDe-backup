$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p11.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- pg 55435 ---' | Add-Content $out -Encoding utf8
try { $t = Test-NetConnection -ComputerName 127.0.0.1 -Port 55435 -InformationLevel Quiet -WarningAction SilentlyContinue; "pg55435=$t" | Add-Content $out -Encoding utf8 } catch { "pg err $($_.Exception.Message)" | Add-Content $out -Encoding utf8 }
'--- .env backend exists? ---' | Add-Content $out -Encoding utf8
$be = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env'
"backend .env exists=" + (Test-Path $be) | Add-Content $out -Encoding utf8
if (Test-Path $be) { (Get-Content $be) | ForEach-Object { if ($_ -match 'PASSWORD|SECRET|CLIENT_ID') { ($_ -replace '=.*','=<redacted>') } else { $_ } } | Add-Content $out -Encoding utf8 }
'--- storefront env ---' | Add-Content $out -Encoding utf8
$sf = 'C:\Users\USER\Desktop\MaikeDe\maikede-storefront\.env.local'
"storefront .env.local exists=" + (Test-Path $sf) | Add-Content $out -Encoding utf8
if (Test-Path $sf) { Get-Content $sf | Add-Content $out -Encoding utf8 }
'--- service processes (postgres) ---' | Add-Content $out -Encoding utf8
Get-Process postgres -ErrorAction SilentlyContinue | Select-Object -First 3 Id,ProcessName | ForEach-Object { "$($_.Id) $($_.ProcessName)" } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8