$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$backend = "$base\maikede-backend\apps\backend"
$envLine = Get-Content "$backend\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$baseUrl = $envLine.Substring('DATABASE_URL='.Length).Trim()
$u = [uri]$baseUrl
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
$dbUrl = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/medusa_r4_acceptance"
$bat = "$base\mcp-results\r4-server.bat"
@"
@echo off
cd /d "$backend"
set DATABASE_URL=$dbUrl
set PORT=9610
set NODE_ENV=development
call npx medusa db:migrate > "$base\mcp-results\r4-migrate.log" 2>&1
call npm run dev > "$base\mcp-results\r4-server.log" 2>&1
"@ | Set-Content -Encoding ascii $bat
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru
'server-pid=' + $p.Id | Set-Content "$base\mcp-results\r4-live.txt"
# also recreate the acceptance DB
docker exec maikede-pg psql -U $user -d postgres -c "DROP DATABASE IF EXISTS medusa_r4_acceptance" *> "$base\mcp-results\r4-db-create.log"
docker exec maikede-pg psql -U $user -d postgres -c "CREATE DATABASE medusa_r4_acceptance" *>> "$base\mcp-results\r4-db-create.log"
'db-create-exit=' + $LASTEXITCODE | Add-Content "$base\mcp-results\r4-live.txt"
