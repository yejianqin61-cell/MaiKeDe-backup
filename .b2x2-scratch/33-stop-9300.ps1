$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$repo\.b2x2-scratch\33-stop-9300.txt"
"# started: $((Get-Date).ToString('o'))" | Out-File -Encoding utf8 $out
$c = Get-NetTCPConnection -LocalPort 9300 -State Listen -ErrorAction SilentlyContinue
if (-not $c) {
  "9300 already closed" | Out-File -Append -Encoding utf8 $out
} else {
  $pid9300 = $c[0].OwningProcess
  $p = Get-CimInstance Win32_Process -Filter "ProcessId=$pid9300"
  "listener pid=$pid9300 cmd=$($p.CommandLine)" | Out-File -Append -Encoding utf8 $out
  if ($p.CommandLine -match 'medusa' -and $p.CommandLine -match '9300') {
    Stop-Process -Id $pid9300 -Force -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 2
    "stopped $pid9300" | Out-File -Append -Encoding utf8 $out
  } else {
    "refused to stop: command line does not look like the 9300 medusa server" | Out-File -Append -Encoding utf8 $out
  }
}
"## ports after" | Out-File -Append -Encoding utf8 $out
foreach ($port in 8000, 8001, 9100, 9300) {
  $x = Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue
  if ($x) {
    $proc = Get-Process -Id $x[0].OwningProcess -ErrorAction SilentlyContinue
    "$port LISTEN pid=$($x[0].OwningProcess) $($proc.ProcessName)" | Out-File -Append -Encoding utf8 $out
  } else {
    "$port closed" | Out-File -Append -Encoding utf8 $out
  }
}
"# finished: $((Get-Date).ToString('o'))" | Out-File -Append -Encoding utf8 $out
