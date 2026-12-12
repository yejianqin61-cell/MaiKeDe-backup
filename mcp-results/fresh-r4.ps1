# R-4 acceptance: fresh isolated backend on PORT 9610 (DB medusa_r4_acceptance)
$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$res = "$base\mcp-results"
$lines = New-Object System.Collections.Generic.List[string]

# stop any earlier acceptance server (pid file + port owner)
$pidFile = "$res\r4-server.pid"
if (Test-Path $pidFile) { $old = (Get-Content $pidFile | Select-Object -First 1); if ($old -match '^\d+$') { Stop-Process -Id ([int]$old) -Force -ErrorAction SilentlyContinue; $lines.Add("stopped old=$old") } }
try { Get-NetTCPConnection -LocalPort 9610 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; $lines.Add("stopped listener=$($_.OwningProcess)") } } catch {}

# reset DB
$envLine = Get-Content "$be\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [uri]($envLine.Substring('DATABASE_URL='.Length).Trim())
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
docker exec maikede-pg psql -U $user -d postgres -c "DROP DATABASE IF EXISTS medusa_r4_acceptance WITH (FORCE)" *> "$res\r4-db-create.log"
docker exec maikede-pg psql -U $user -d postgres -c "CREATE DATABASE medusa_r4_acceptance" *>> "$res\r4-db-create.log"
$lines.Add("db-exit=$LASTEXITCODE")

$env:DATABASE_URL = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/medusa_r4_acceptance"
Set-Location $be

# migrate + admin user
& npx medusa db:migrate *> "$res\r4-migrate.log"
$lines.Add("migrate-exit=$LASTEXITCODE")
& npx medusa user -e accept-admin@example.test -p 'AcceptPass_2026!' *> "$res\r4-adminuser.log"
$lines.Add("user-exit=$LASTEXITCODE")

# start server in background, log to file
$env:PORT = '9610'
$env:NODE_ENV = 'development'
$p = Start-Process -FilePath 'npm.cmd' -ArgumentList @('run','dev') -WorkingDirectory $be -WindowStyle Hidden -PassThru -RedirectStandardOutput "$res\r4-server.log" -RedirectStandardError "$res\r4-server-err.log"
$p.Id | Set-Content $pidFile
$lines.Add("server-pid=$($p.Id)")

# wait for health
$ok = $false
foreach ($i in 1..30) {
  try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { $ok = $true; $lines.Add("health-ok-after=$i"); break } } catch {}
  Start-Sleep -Seconds 4
}
$lines.Add("health=$ok")
($lines -join "`r`n") | Set-Content -Encoding utf8 "$res\r4-fresh.txt"
