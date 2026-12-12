$ErrorActionPreference = 'Stop'
Set-Location 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$env:DATABASE_URL = 'postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance'
$env:PORT = '9610'
$env:NODE_ENV = 'development'
$pidFile = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.pid'
$logFile = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.log'
"" | Out-File -Encoding utf8 $logFile
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', "npx medusa develop >> `"$logFile`" 2>&1" -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru
$p.Id | Out-File -Encoding utf8 $pidFile
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 3; if ($r.StatusCode -eq 200) { $ready = $true; break } } catch {}
}
"ready=$ready pid=$($p.Id)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-live.txt'
