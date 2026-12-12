$log = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run2.log'
$err = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run2.err.log'
Remove-Item $log, $err -ErrorAction SilentlyContinue
$ps1 = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-boot-audit2.ps1'
$inner = @'
$ErrorActionPreference = "Continue"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
$env:DATABASE_URL = "postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance"
$env:PORT = "9610"
$p = Start-Process -FilePath "node.exe" -ArgumentList '--require','C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-envdiag.js','C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js','develop','--no-lint' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -RedirectStandardOutput 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run2.log' -RedirectStandardError 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-run2.err.log' -PassThru
$p.Id | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-pid.txt'
Start-Sleep -Seconds 45
'inner-done'
'@
$inner | Set-Content -Path $ps1 -Encoding utf8
$p = Start-Process -FilePath 'powershell.exe' -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-File',$ps1 -WindowStyle Hidden -PassThru
Start-Sleep -Seconds 48
"wrapper=$($p.Id)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-audit-status.txt'
