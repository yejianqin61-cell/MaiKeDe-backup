$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\08-check9300.txt"
"" | Out-File -Encoding utf8 $out
"now: $(Get-Date -Format o)" | Out-File -Append -Encoding utf8 $out
"== 9300 listen ==" | Out-File -Append -Encoding utf8 $out
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -eq 9300 } |
  Select-Object LocalPort,OwningProcess | Format-Table -AutoSize | Out-File -Append -Encoding utf8 $out
"== health 9300 ==" | Out-File -Append -Encoding utf8 $out
try { $r = Invoke-WebRequest -Uri "http://127.0.0.1:9300/health" -TimeoutSec 4 -UseBasicParsing; "health: $($r.StatusCode)" | Out-File -Append -Encoding utf8 $out } catch { "health ERR: $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $out }
"== ps1 processes ==" | Out-File -Append -Encoding utf8 $out
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Select-Object ProcessId, @{n='cmd';e={$_.CommandLine}} |
  Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
"== build artifact ==" | Out-File -Append -Encoding utf8 $out
$g = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.medusa\server\src\lib\certification-gate.js"
if (Test-Path $g) { (Get-Item $g).LastWriteTime.ToString("o") | Out-File -Append -Encoding utf8 $out } else { "absent" | Out-File -Append -Encoding utf8 $out }
