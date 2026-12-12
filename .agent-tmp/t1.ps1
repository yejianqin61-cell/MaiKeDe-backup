$ErrorActionPreference='Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\t1.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
cd 'C:\Users\USER\Desktop\MaikeDe'
'=== GIT STATUS ===' | Add-Content $out -Encoding utf8
git status --porcelain 2>&1 | Add-Content $out -Encoding utf8
'=== GIT LOG ===' | Add-Content $out -Encoding utf8
git log --oneline -15 2>&1 | Add-Content $out -Encoding utf8
'=== BRANCH ===' | Add-Content $out -Encoding utf8
git rev-parse --abbrev-ref HEAD 2>&1 | Add-Content $out -Encoding utf8
'=== SEARCH xlsx ===' | Add-Content $out -Encoding utf8
Get-ChildItem -Path 'C:\Users\USER\Desktop\MaikeDe' -Recurse -File -Include *.ts,*.cjs,*.js,*.md,*.json -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -notmatch 'node_modules|\\.git\\|mcp-results|\\.agent-tmp' } |
  Select-String -Pattern 'xlsx|exceljs|sheetjs|XLSX' -SimpleMatch:$false -ErrorAction SilentlyContinue |
  ForEach-Object { $_.Path.Replace('C:\Users\USER\Desktop\MaikeDe\','') + ':' + $_.LineNumber + ': ' + $_.Line.Trim() } |
  Select-Object -First 60 | Add-Content $out -Encoding utf8
'=== BACKEND script dir ===' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\src\scripts' | ForEach-Object { "$($_.Name)  $($_.Length)  $($_.LastWriteTime.ToString('o'))" } | Add-Content $out -Encoding utf8
'=== DOCS tasks tree ===' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe\docs' -Recurse -File | ForEach-Object { $_.FullName.Replace('C:\Users\USER\Desktop\MaikeDe\','') + '  ' + $_.LastWriteTime.ToString('o') } | Add-Content $out -Encoding utf8
'EXIT=' + $LASTEXITCODE | Add-Content $out -Encoding utf8
'=== done ===' | Add-Content $out -Encoding utf8
