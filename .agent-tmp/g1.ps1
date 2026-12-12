$ErrorActionPreference='Continue'
cd 'C:\Users\USER\Desktop\MaikeDe'
"=== GIT LOG ===" | Out-File -Encoding utf8 g1.txt
git log --oneline -15 2>&1 | Out-File -Encoding utf8 -Append g1.txt
"=== GIT STATUS ===" | Out-File -Encoding utf8 -Append g1.txt
git status --porcelain 2>&1 | Out-File -Encoding utf8 -Append g1.txt
"=== E2E TREE ===" | Out-File -Encoding utf8 -Append g1.txt
Get-ChildItem -Recurse -File maikede-e2e -Exclude node_modules | Where-Object { $_.FullName -notmatch 'node_modules' } | ForEach-Object { $_.FullName.Replace('C:\Users\USER\Desktop\MaikeDe\','') } | Out-File -Encoding utf8 -Append g1.txt
"EXIT=$LASTEXITCODE" | Out-File -Encoding utf8 -Append g1.txt