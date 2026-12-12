$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate.txt'
$ps1 = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate-inner.ps1'
$inner = @'
$ErrorActionPreference = "Continue"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$env:DATABASE_URL = "postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance"
$env:PORT = "9610"
& node "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js" db:migrate *> "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate.log"
"migrate-exit=$LASTEXITCODE" | Out-File -Encoding utf8 "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate-status.txt"
'@
$inner | Set-Content -Path $ps1 -Encoding utf8
$p = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$ps1 -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 75
"wrapper=$($p.Id) exited=$($p.HasExited)" | Out-File -Encoding utf8 $out
