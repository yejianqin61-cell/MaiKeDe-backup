$ErrorActionPreference = "Continue"
$work = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
Set-Location $work
$log = "$out\03-server-prep.txt"
"# started: $((Get-Date).ToString('o'))" | Set-Content -Encoding utf8 $log
$port = (Get-Content .env | Where-Object { $_ -match "^PORT=" } | ForEach-Object { ($_ -split "=")[1] })
"PORT in .env: $port" | Add-Content -Encoding utf8 $log
"# creating dev admin user b2xr6-recheck@example.invalid" | Add-Content -Encoding utf8 $log
$userOut = & npx medusa user -e b2xr6-recheck@example.invalid -p "B2xR6-Recheck-2026" 2>&1
$userCode = $LASTEXITCODE
$userOut | Add-Content -Encoding utf8 $log
"# user exit code: $userCode" | Add-Content -Encoding utf8 $log
"# starting medusa develop" | Add-Content -Encoding utf8 $log
$serverLog = "$out\03-server.log"
$p = Start-Process -FilePath "cmd.exe" -ArgumentList "/c npx medusa develop > `"$serverLog`" 2>&1" -WorkingDirectory $work -WindowStyle Hidden -PassThru
"# server pid: $($p.Id)" | Add-Content -Encoding utf8 $log
$ready = $false
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 3
  try {
    $r = Invoke-WebRequest -Uri "http://localhost:$port/health" -UseBasicParsing -TimeoutSec 3
    if ($r.StatusCode -eq 200) { $ready = $true; "# health 200 after $((($i+1)*3))s: $($r.Content)" | Add-Content -Encoding utf8 $log; break }
  } catch { }
}
if (-not $ready) { "# NOT READY after 180s" | Add-Content -Encoding utf8 $log }
