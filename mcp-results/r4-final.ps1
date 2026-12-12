$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-final.txt"
git -C $base show --stat --oneline HEAD 2>&1 | Out-File -Encoding utf8 $out
'--- untracked (must show only pre-existing scratch dirs + mcp-results) ---' | Out-File -Append -Encoding utf8 $out
git -C $base status --short 2>&1 | Out-File -Append -Encoding utf8 $out
'--- stop acceptance server on 9610 ---' | Out-File -Append -Encoding utf8 $out
try { Get-NetTCPConnection -LocalPort 9610 -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue; "stopped=$($_.OwningProcess)" | Out-File -Append -Encoding utf8 $out } } catch { 'no listener' | Out-File -Append -Encoding utf8 $out }
Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.CommandLine -match 'medusajs' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; "stopped-node=$($_.ProcessId)" | Out-File -Append -Encoding utf8 $out }
