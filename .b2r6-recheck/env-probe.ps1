$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\env-probe.txt"
$lines = @()
$lines += "=== LISTEN 9000/9001/5432 ==="
$lines += (Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $_.LocalPort -in 9000,9001,5432,8000 } | ForEach-Object { "$($_.LocalAddress):$($_.LocalPort) pid=$($_.OwningProcess)" } | Out-String)
$lines += "=== NODE PROCS ==="
$lines += (Get-CimInstance Win32_Process -Filter "Name='node.exe'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)".Substring(0, [Math]::Min(240, "$($_.ProcessId) $($_.CommandLine)".Length)) } | Out-String)
$lines += "=== DOCKER PS ==="
$lines += (docker ps --format "{{.Names}} {{.Image}} {{.Status}} {{.Ports}}" 2>&1 | Out-String)
$lines += "=== ENV KEY NAMES (backend) ==="
$envPath = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.env"
if (Test-Path $envPath) {
  $lines += ((Get-Content $envPath) | ForEach-Object { ($_ -split "=")[0] } | Out-String)
} else { $lines += "no .env" }
$lines += "=== NODE/NPM ==="
$lines += (node -v 2>&1 | Out-String)
$lines += (npm -v 2>&1 | Out-String)
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
