$ErrorActionPreference='Continue'
$root = 'C:\Users\USER\Desktop\MaikeDe'
$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\amend.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
$msgFile = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\b2xlsx\commit-msg-clean.txt'
$msg = @'
test(catalog): accept B2 Excel import as unverified with evidence

Independent test-side run of the B2 / R-3 import path against the dev
database:

- no .xlsx ingestion exists yet: the delivered script reads UTF-8 text,
  the native Medusa parser is CSV only, and no xlsx library is installed.
  Handing a real workbook over exits 1 ("Product handle is required...")
  and writes nothing.
- the same cells as CSV import fine: 2 products, 4 SKUs, bilingual
  metadata, Workwear > Jackets, 4 exported rows, and a repeat run in a
  new process creates 0.
- the gap is reproducible from the committed fixture and probe scripts.

Docs and evidence only; no backend, storefront or test code touched.
'@
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[IO.File]::WriteAllText($msgFile, $msg, $utf8NoBom)
'msg bytes first3=' + (((Get-Content $msgFile -Encoding byte -TotalCount 3) | ForEach-Object { $_.ToString('x2') }) -join ' ') | Add-Content $out -Encoding utf8
Push-Location $root
(git -c user.name='Ye Jianqin' -c user.email='yejianqin61@gmail.com' commit --amend -F $msgFile) 2>&1 | Add-Content $out -Encoding utf8
"amendRC=$LASTEXITCODE" | Add-Content $out -Encoding utf8
'--- log ---' | Add-Content $out -Encoding utf8
(git log --oneline -3) 2>&1 | Add-Content $out -Encoding utf8
'--- full subject bytes ---' | Add-Content $out -Encoding utf8
(git show -s --format='%s' HEAD) 2>&1 | Add-Content $out -Encoding utf8
'--- files still in HEAD ---' | Add-Content $out -Encoding utf8
(git show --name-only --format='' HEAD | Measure-Object -Line).Lines | Add-Content $out -Encoding utf8
'--- status ---' | Add-Content $out -Encoding utf8
(git status --porcelain) 2>&1 | Add-Content $out -Encoding utf8
Pop-Location
'=== done ===' | Add-Content $out -Encoding utf8
