$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$res = "$base\mcp-results"
$lines = New-Object System.Collections.Generic.List[string]
# stop everything listening on 9610
try { Get-NetTCPConnection -LocalPort 9610 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; $lines.Add("stopped=$($_.OwningProcess)") } } catch { $lines.Add('nettcp: ' + $_.Exception.Message) }
Start-Sleep -Seconds 3
$envLine = Get-Content "$be\.env" | Where-Object { $_ -match '^DATABASE_URL=' } | Select-Object -First 1
$u = [uri]($envLine.Substring('DATABASE_URL='.Length).Trim())
$pw = $u.UserInfo.Split(':')[1]
$user = $u.UserInfo.Split(':')[0]
$env:DATABASE_URL = "postgres://$user`:$pw@127.0.0.1`:$($u.Port)/medusa_r4_acceptance"
$env:PORT = '9610'
$env:NODE_ENV = 'production'
Set-Location $be
$p = Start-Process -FilePath "$base\maikede-backend\node_modules\.bin\medusa.cmd" -ArgumentList @('start','--no-verbose') -WorkingDirectory $be -WindowStyle Hidden -PassThru -RedirectStandardOutput "$res\r4-start.log" -RedirectStandardError "$res\r4-start-err.log"
$lines.Add("start-pid=$($p.Id)")
($lines -join "`r`n") | Set-Content -Encoding utf8 "$res\r4-start2.txt"
