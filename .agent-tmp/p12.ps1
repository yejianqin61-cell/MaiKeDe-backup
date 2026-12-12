$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p12.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- docker ps -a ---' | Add-Content $out -Encoding utf8
docker ps -a --format '{{.Names}} | {{.Image}} | {{.Status}} | {{.Ports}}' 2>&1 | Add-Content $out -Encoding utf8
'--- docker ok? ---' | Add-Content $out -Encoding utf8
"dockerRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
'--- compose files in repo ---' | Add-Content $out -Encoding utf8
Get-ChildItem -Path 'C:\Users\USER\Desktop\MaikeDe' -Recurse -Depth 3 -Include 'docker-compose*.yml','docker-compose*.yaml','compose.yml' -File -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Add-Content $out -Encoding utf8
'--- .agent-tmp scripts mentioning pg/docker ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp' -File | ForEach-Object { $_.Name } | Add-Content $out -Encoding utf8
'--- postgres installation ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Program Files\PostgreSQL' -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Add-Content $out -Encoding utf8
'--- done ---' | Add-Content $out -Encoding utf8