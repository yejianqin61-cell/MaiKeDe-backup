$wd = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$bat = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-boot-audit.bat'
$log = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run.log'
@"
@echo off
cd /d "$wd"
set DATABASE_URL=postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance
set PORT=9610
call npx medusa develop --require ../../mcp-results/r4-envdiag.js > "$log" 2>&1
echo exit=%ERRORLEVEL% >> "$log"
"@ | Set-Content -Path $bat -Encoding ascii
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 40
"pid=$($p.Id)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-status.txt'
