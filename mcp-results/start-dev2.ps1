$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$res = "$base\mcp-results"
$lines = New-Object System.Collections.Generic.List[string]
try { Get-NetTCPConnection -LocalPort 9610 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; $lines.Add("stopped=$($_.OwningProcess)") } } catch {}
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'medusajs|medusa.cmd' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; $lines.Add("stopped-node=$($_.ProcessId)") }
Start-Sleep -Seconds 2
$envLine = Get-Content "$be\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [uri]($envLine.Substring('DATABASE_URL='.Length).Trim())
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
$env:DATABASE_URL = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/medusa_r4_acceptance"
$env:PORT = '9610'
$env:NODE_ENV = 'development'
Set-Location $be
$p = Start-Process -FilePath "$base\maikede-backend\node_modules\.bin\medusa.cmd" -ArgumentList @('develop') -WorkingDirectory $be -WindowStyle Hidden -PassThru -RedirectStandardOutput "$res\r4-dev.log" -RedirectStandardError "$res\r4-dev-err.log"
$lines.Add("dev-pid=$($p.Id)")
$ok = $false
foreach ($i in 1..30) { try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 5; if ($r.StatusCode -eq 200) { $ok = $true; $lines.Add("health-after=$i"); break } } catch {}; Start-Sleep -Seconds 3 }
$lines.Add("health=$ok")
if ($ok) {
  $h = @{ 'content-type' = 'application/json' }
  $tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}' -TimeoutSec 10).token
  $h2 = @{ authorization = "Bearer " + $tok }
  foreach ($pp in @('/admin/fulfillment-sets','/admin/stock-locations','/admin/products?limit=1','/admin/orders','/admin/shipping-options')) {
    try { $r2 = Invoke-WebRequest -Uri ("http://127.0.0.1:9610" + $pp) -Headers $h2 -UseBasicParsing -TimeoutSec 15; "route $pp => $($r2.StatusCode)" | Add-Content "$res\r4-dev.log.probe" } catch { "route $pp => ERR " + $_.Exception.Message | Add-Content "$res\r4-dev.log.probe" }
  }
}
($lines -join "`r`n") | Set-Content -Encoding utf8 "$res\r4-start2.txt"
