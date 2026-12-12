$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-node.txt'
$bat = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-run.bat'
@"
@echo off
node "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-pg-probe.js" >> "$out" 2>&1
echo exit=%ERRORLEVEL% >> "$out"
"@ | Set-Content -Path $bat -Encoding ascii
$p = Start-Process -FilePath $bat -WindowStyle Hidden -PassThru -Wait
"bat-exit=$($p.ExitCode)"
