$ErrorActionPreference = 'Continue'
$targets = @{ 'r4-server' = @(17488, 34500, 33304, 28812); 'r4-migrate' = @(20868) }
$lines = New-Object System.Collections.Generic.List[string]
foreach ($k in $targets.Keys) {
  foreach ($id in $targets[$k]) {
    $p = Get-Process -Id $id -ErrorAction SilentlyContinue
    if ($p) { Stop-Process -Id $id -Force -ErrorAction SilentlyContinue; $lines.Add("stopped $k $id") } else { $lines.Add("gone $k $id") }
  }
}
$lines | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-kill.txt'
