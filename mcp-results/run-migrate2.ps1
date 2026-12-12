$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-demo-user.txt'
$owner = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-make-owner.ps1'
$inner = @'
$ErrorActionPreference = "Continue"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$env:DATABASE_URL = "postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance"
$env:PORT = "9610"
& node "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js" db:migrate *> "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate2.log"
"migrate-exit=$LASTEXITCODE" | Out-File -Encoding utf8 "C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate2-status.txt"
'@
$inner | Set-Content -Path $owner -Encoding utf8
$p = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$owner -WindowStyle Hidden -PassThru
$p.WaitForExit(150000) | Out-Null
"exited=$($p.HasExited)" | Out-File -Encoding utf8 $out
