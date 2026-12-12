param([string]$DbName = 'medusa_r4_acceptance', [int]$Port = 9610)
$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-live.txt"
$backend = "$base\maikede-backend\apps\backend"
$lines = New-Object System.Collections.Generic.List[string]

# 1) derive the DB base URL from the repo's own .env (never log the password)
$envLine = Get-Content "$backend\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
if (-not $envLine) { Set-Content $out 'no DATABASE_URL'; exit 1 }
$baseUrl = $envLine.Substring('DATABASE_URL='.Length).Trim()
$u = [uri]$baseUrl
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
$dbUrl = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/$DbName"
$adminUrl = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/postgres"

# 2) (re)create the isolated DB via psql inside the container
docker exec maikede-pg psql -U $user -d postgres -c "DROP DATABASE IF EXISTS $DbName" *>> "$base\mcp-results\r4-db-create.log"
docker exec maikede-pg psql -U $user -d postgres -c "CREATE DATABASE $DbName" *>> "$base\mcp-results\r4-db-create.log"
if ($LASTEXITCODE -ne 0) { $lines.Add('db-create=FAILED'); ($lines -join "`r`n") | Set-Content $out; exit 1 }
$lines.Add('db-create=OK')

# 3) start the backend hidden against that DB, redirecting output to a log
$bat = "$base\mcp-results\r4-server.bat"
@"
@echo off
cd /d "$backend"
set DATABASE_URL=$dbUrl
set PORT=$Port
set NODE_ENV=development
call npx medusa db:migrate >> "$base\mcp-results\r4-migrate.log" 2>&1
call npm run dev >> "$base\mcp-results\r4-server.log" 2>&1
"@ | Set-Content -Encoding ascii $bat
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru
$lines.Add('pid=' + $p.Id)
$lines.Add('port=' + $Port)
($lines -join "`r`n") | Set-Content $out
