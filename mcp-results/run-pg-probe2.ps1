$bat = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-run2.bat'
@"
@echo off
node "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-probe2.js"
"@ | Set-Content -Path $bat -Encoding ascii
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru -Wait
Start-Sleep -Seconds 2
"bat-exit=$($p.ExitCode)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-status.txt'
