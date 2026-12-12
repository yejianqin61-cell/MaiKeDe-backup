$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server3.log'
$err = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server3.err.log'
Remove-Item $log, $err -ErrorAction SilentlyContinue
$wd = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$env:DATABASE_URL = 'postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance'
$env:PORT = '9610'
$p = Start-Process -FilePath 'node.exe' -ArgumentList '--require','C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-envdiag.js','C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js','develop','--no-lint' -WorkingDirectory $wd -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError $err -PassThru
$ready = $false
for ($i = 0; $i -lt 100; $i++) {
  Start-Sleep -Seconds 2
  try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}
}
"pid=$($p.Id) ready=$ready waited=$($i*2)s" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-live.txt'
