$out = 'C:\Users\USER\Desktop\MaikeDe\.agent-tmp\p22.txt'
Set-Content -Path $out -Value ('=== started ' + (Get-Date -Format o)) -Encoding utf8
'--- grep dsh / deepseek harness in docs+agent files ---' | Add-Content $out -Encoding utf8
Get-ChildItem 'C:\Users\USER\Desktop\MaikeDe' -Recurse -Include '*.md' -File -ErrorAction SilentlyContinue | Where-Object { $_.FullName -notmatch 'node_modules' } | Select-String -Pattern 'dsh|DeepSeek Harness|deepseek harness|harness' -SimpleMatch:$false | ForEach-Object { "$($_.Path):$($_.LineNumber): $($_.Line.Trim())" } | Select-Object -First 40 | Add-Content $out -Encoding utf8
'--- dsh profiles dir ---' | Add-Content $out -Encoding utf8
$h = Join-Path $env:USERPROFILE '.dsh'
"dsh home exists=" + (Test-Path $h) | Add-Content $out -Encoding utf8
if (Test-Path $h) { Get-ChildItem $h -Recurse -Depth 2 | ForEach-Object { $_.FullName } | Select-Object -First 40 | Add-Content $out -Encoding utf8 }
'--- done ---' | Add-Content $out -Encoding utf8