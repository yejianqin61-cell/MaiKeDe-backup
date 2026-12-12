$ErrorActionPreference = 'Continue'
$scratch = 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch'
$out = Join-Path $scratch '22-verify.txt'
$f = Join-Path $scratch 'b2x2-api3.mjs'
"# file: $f" | Out-File -Encoding utf8 $out
"exists: $(Test-Path $f)  size: $((Get-Item $f -ErrorAction SilentlyContinue).Length)" | Out-File -Append -Encoding utf8 $out
"## node --check" | Out-File -Append -Encoding utf8 $out
& node --check $f 2>&1 | Out-File -Append -Encoding utf8 $out
"exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"## key lines" | Out-File -Append -Encoding utf8 $out
Select-String -LiteralPath $f -Pattern 'P1 cleanup|const csvCell|JSON.stringify\(\{\}\)|P0 pilot|startsWith\("b2x2-"\)' | ForEach-Object { "$($_.LineNumber): $($_.Line.Trim())" } | Out-File -Append -Encoding utf8 $out
"## diff vs api2 (line count)" | Out-File -Append -Encoding utf8 $out
"api2=$((Get-Content $scratch\b2x2-api2.mjs).Count) api3=$((Get-Content $f).Count)" | Out-File -Append -Encoding utf8 $out
