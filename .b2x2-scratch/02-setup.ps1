$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\02-setup.txt"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
"" | Out-File -Encoding utf8 $out
"== package.json scripts ==" | Out-File -Append -Encoding utf8 $out
node -p "JSON.stringify(require('./package.json').scripts,null,1)" 2>&1 | Out-File -Append -Encoding utf8 $out
"== packageManager (root) ==" | Out-File -Append -Encoding utf8 $out
node -p "require('../../package.json').packageManager ?? 'unset'" 2>&1 | Out-File -Append -Encoding utf8 $out
"== .env keys (names only) ==" | Out-File -Append -Encoding utf8 $out
if (Test-Path .env) { (Get-Content .env) | ForEach-Object { ($_ -split '=')[0] } | Out-File -Append -Encoding utf8 $out } else { "no .env" | Out-File -Append -Encoding utf8 $out }
"== PORT in .env ==" | Out-File -Append -Encoding utf8 $out
if (Test-Path .env) { (Get-Content .env | Select-String '^PORT=') -replace '=.*','=<set>' | Out-File -Append -Encoding utf8 $out }
"== build output present ==" | Out-File -Append -Encoding utf8 $out
if (Test-Path .medusa\server) { "yes" | Out-File -Append -Encoding utf8 $out } else { "no" | Out-File -Append -Encoding utf8 $out }
if (Test-Path .medusa\server\src\lib\certification-gate.js) { (Get-Item .medusa\server\src\lib\certification-gate.js).LastWriteTime.ToString("o") | Out-File -Append -Encoding utf8 $out }
"== develop help ==" | Out-File -Append -Encoding utf8 $out
& npx medusa develop --help 2>&1 | Out-File -Append -Encoding utf8 $out
"EXIT=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
