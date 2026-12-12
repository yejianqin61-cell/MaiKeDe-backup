$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\00-env.txt"
"== node ==" | Out-File -Encoding utf8 $out
node -v 2>&1 | Out-File -Append -Encoding utf8 $out
"== ports ==" | Out-File -Append -Encoding utf8 $out
Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue |
  Where-Object { $_.LocalPort -in 5432,9000,9100,5173,8000 } |
  Select-Object LocalAddress,LocalPort,OwningProcess | Format-Table -AutoSize |
  Out-File -Append -Encoding utf8 $out
"== postgres process ==" | Out-File -Append -Encoding utf8 $out
Get-Process postgres -ErrorAction SilentlyContinue | Select-Object -First 2 Id,ProcessName |
  Format-Table -AutoSize | Out-File -Append -Encoding utf8 $out
"== node processes (medusa) ==" | Out-File -Append -Encoding utf8 $out
Get-CimInstance Win32_Process -Filter "Name='node.exe'" -ErrorAction SilentlyContinue |
  Select-Object ProcessId, @{n='cmd';e={$_.CommandLine.Substring(0,[Math]::Min(140,$_.CommandLine.Length))}} |
  Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
"== http 9000 ==" | Out-File -Append -Encoding utf8 $out
try { $r = Invoke-WebRequest -Uri "http://127.0.0.1:9000/health" -TimeoutSec 4 -UseBasicParsing; "9000 health: $($r.StatusCode)" | Out-File -Append -Encoding utf8 $out } catch { "9000 health: ERR $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $out }
"== http 9100 ==" | Out-File -Append -Encoding utf8 $out
try { $r = Invoke-WebRequest -Uri "http://127.0.0.1:9100/health" -TimeoutSec 4 -UseBasicParsing; "9100 health: $($r.StatusCode)" | Out-File -Append -Encoding utf8 $out } catch { "9100 health: ERR $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $out }
"== done ==" | Out-File -Append -Encoding utf8 $out
