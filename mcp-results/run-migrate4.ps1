$ErrorActionPreference = 'Continue'
$wd = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$lines = New-Object System.Collections.Generic.List[string]
"run-start $(Get-Date -Format o)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate4-status.txt'
$p = Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' -ArgumentList 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js','db:migrate' -WorkingDirectory $wd -Environment @{ DATABASE_URL = 'postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance'; PORT = '9610' } -WindowStyle Hidden -RedirectStandardOutput 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate4.txt' -RedirectStandardError 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate4.err.txt' -PassThru
$done = $p.WaitForExit(150000)
"waited-done=$done exited=$($p.HasExited) code=$($p.ExitCode)" | Out-File -Append -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate4-status.txt'
