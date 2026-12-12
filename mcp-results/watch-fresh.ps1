Start-Sleep -Seconds 45
$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$lines = New-Object System.Collections.Generic.List[string]
$pidFile = "$res\r4-server.pid"
$lines.Add('pid-file=' + (Get-Content $pidFile -ErrorAction SilentlyContinue))
$lines.Add('db=' + ((Get-Content "$res\r4-db-create.log" -ErrorAction SilentlyContinue) -join ' / '))
$lines.Add('migrate-tail=' + ((Get-Content "$res\r4-migrate.log" -Tail 5 -ErrorAction SilentlyContinue) -join ' / '))
$lines.Add('user-tail=' + ((Get-Content "$res\r4-adminuser.log" -Tail 3 -ErrorAction SilentlyContinue) -join ' / '))
$lines.Add('server-err=' + ((Get-Content "$res\r4-server-err.log" -Tail 5 -ErrorAction SilentlyContinue) -join ' / '))
try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 5; $lines.Add('health=' + $r.StatusCode) } catch { $lines.Add('health[ERR]=' + $_.Exception.Message) }
($lines -join "`r`n") | Set-Content -Encoding utf8 "$res\r4-fresh.txt"
