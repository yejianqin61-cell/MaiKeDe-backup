$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-live.txt'
$lines = New-Object System.Collections.Generic.List[string]
$wd = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$bat = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.bat'
@"
@echo off
cd /d "$wd"
set DATABASE_URL=postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance
set PORT=9610
node --version > C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-bat-node.txt 2>&1
call npx medusa develop >> C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.log 2>&1
"@ | Set-Content -Path $bat -Encoding ascii
"" | Set-Content -Path 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-server.log'
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru
$lines.Add("pid=$($p.Id)")
$ready = $false
for ($i = 0; $i -lt 45; $i++) {
  Start-Sleep -Seconds 2
  if (Test-Path 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-bat-node.txt') { $lines.Add('bat-node=' + (Get-Content 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-bat-node.txt')); break }
}
try { $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/health' -UseBasicParsing -TimeoutSec 3; $ready = $r.StatusCode -eq 200 } catch { $ready = $false }
$lines.Add("health=$ready")
$lines | Out-File -Encoding utf8 $out
