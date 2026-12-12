$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-status.txt"
$lines = New-Object System.Collections.Generic.List[string]
$ok = $false
foreach ($i in 1..3) {
  try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 10; $lines.Add("try$i health=" + $r.StatusCode); $ok = $true; break }
  catch { $lines.Add("try$i[ERR]=" + $_.Exception.Message); Start-Sleep -Seconds 20 }
}
if ($ok) {
  try {
    $probe = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/store/products' -UseBasicParsing -TimeoutSec 10 -Headers @{ 'x-publishable-api-key' = 'x' }
    $lines.Add('store-products=' + $probe.StatusCode)
  } catch {
    $lines.Add('store-products=' + $_.Exception.Response.StatusCode.value__)
  }
}
try { $lines.Add('--- server.log tail ---'); (Get-Content "$base\mcp-results\r4-server.log" -Tail 12) | ForEach-Object { $lines.Add($_) } } catch { $lines.Add('log[ERR]') }
try { $lines.Add('--- migrate.log tail ---'); (Get-Content "$base\mcp-results\r4-migrate.log" -Tail 6) | ForEach-Object { $lines.Add($_) } } catch { $lines.Add('migrate[ERR]') }
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
