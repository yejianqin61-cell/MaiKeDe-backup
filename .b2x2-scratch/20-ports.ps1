$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\20-ports.txt'
"# started: $(Get-Date -Format o)" | Out-File -Encoding utf8 $out
Set-Location 'C:\Users\USER\Desktop\MaikeDe'
"HEAD: $(git rev-parse --short HEAD)" | Out-File -Append -Encoding utf8 $out
"branch: $(git rev-parse --abbrev-ref HEAD)" | Out-File -Append -Encoding utf8 $out
foreach ($p in 8000, 8001, 9100, 9300) {
  $c = Get-NetTCPConnection -LocalPort $p -State Listen -ErrorAction SilentlyContinue
  if ($c) {
    $proc = Get-Process -Id $c[0].OwningProcess -ErrorAction SilentlyContinue
    "$p LISTEN pid=$($c[0].OwningProcess) $($proc.ProcessName)" | Out-File -Append -Encoding utf8 $out
  } else {
    "$p closed" | Out-File -Append -Encoding utf8 $out
  }
}
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9300/health' -UseBasicParsing -TimeoutSec 5
  "9300 health $($r.StatusCode) $($r.Content)" | Out-File -Append -Encoding utf8 $out
} catch {
  "9300 health ERR $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $out
}
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9100/health' -UseBasicParsing -TimeoutSec 5
  "9100 health $($r.StatusCode)" | Out-File -Append -Encoding utf8 $out
} catch {
  "9100 health ERR $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $out
}
"# done" | Out-File -Append -Encoding utf8 $out
