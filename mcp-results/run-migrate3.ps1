$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate2.txt'
$p = Start-Process -FilePath 'node.exe' -ArgumentList 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\cli\cli.js','db:migrate' -WorkingDirectory 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend' -Environment @{ DATABASE_URL = 'postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance'; PORT = '9610' } -WindowStyle Hidden -RedirectStandardOutput $log -RedirectStandardError 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate2.err.txt' -PassThru
$p.WaitForExit(150000) | Out-Null
"exited=$($p.HasExited) code=$($p.ExitCode)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-migrate2-status.txt'
