$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit3.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$msgFile = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit-msg.txt'
Push-Location $root
'--- commit (repo identity, one-shot, no config change) ---' | Add-Content $out -Encoding utf8
(git -c user.name='Ye Jianqin' -c user.email='yejianqin61@gmail.com' -c core.quotepath=false commit -F $msgFile) 2>&1 | Add-Content $out -Encoding utf8
"commitRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
'--- log ---' | Add-Content $out -Encoding utf8
(git log --oneline -3) 2>&1 | Add-Content $out -Encoding utf8
'--- show stat HEAD ---' | Add-Content $out -Encoding utf8
(git show --stat --format='%H%n%an <%ae>%n%s' HEAD) 2>&1 | Add-Content $out -Encoding utf8
'--- status ---' | Add-Content $out -Encoding utf8
(git status --porcelain) 2>&1 | Add-Content $out -Encoding utf8
'--- doc present in HEAD ---' | Add-Content $out -Encoding utf8
(git show --name-only --format='' HEAD) 2>&1 | Add-Content $out -Encoding utf8
Pop-Location
'=== done ===' | Add-Content $out -Encoding utf8
