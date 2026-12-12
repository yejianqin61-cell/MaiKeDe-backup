$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$out = "$base\mcp-results\r4-usercli.txt"
$envLine = Get-Content "$be\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [uri]($envLine.Substring('DATABASE_URL='.Length).Trim())
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
$env:DATABASE_URL = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/medusa_r4_acceptance"
Set-Location $be
"cwd=$(Get-Location)" | Set-Content $out
& npx medusa user -e accept-admin@example.test -p 'AcceptPass_2026!' *>> $out
"exit1=$LASTEXITCODE" | Add-Content $out
