$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit2.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
Push-Location $root
'--- previous identities ---' | Add-Content $out -Encoding utf8
(git log -5 --format='%an <%ae> | %cn <%ce>') 2>&1 | Add-Content $out -Encoding utf8
'--- local config before ---' | Add-Content $out -Encoding utf8
(git config --local --get user.name) 2>&1 | Add-Content $out -Encoding utf8
(git config --local --get user.email) 2>&1 | Add-Content $out -Encoding utf8
(git config --global --get user.name) 2>&1 | Add-Content $out -Encoding utf8
(git config --global --get user.email) 2>&1 | Add-Content $out -Encoding utf8
Pop-Location
'=== done ===' | Add-Content $out -Encoding utf8
