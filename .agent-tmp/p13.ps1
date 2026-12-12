$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p13.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- wsl -l -v ---' | Add-Content $out -Encoding utf8
wsl -l -v 2>&1 | Add-Content $out -Encoding utf8
'--- docker desktop exe ---' | Add-Content $out -Encoding utf8
"dockerDesktop=" + (Test-Path 'C:\Program Files\Docker\Docker\Docker Desktop.exe') | Add-Content $out -Encoding utf8
'--- pg data dirs ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe' -Directory -Force | ForEach-Object { $_.Name } | Add-Content $out -Encoding utf8
'--- search for pgdata ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe' -Recurse -Depth 2 -Directory -Filter '*pgdata*' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8