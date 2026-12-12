$ErrorActionPreference = 'Continue'
$diagnostics = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-node-diag.txt'
& node --version *> $diagnostics
& node -e "console.log('exec-ok', process.version)" *>> $diagnostics
Set-Location 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
$env:DATABASE_URL = 'postgres://medusa:medusa@127.0.0.1:55435/medusa_r4_acceptance'
$env:PORT = '9610'
$p = Start-Process -FilePath 'cmd.exe' -ArgumentList '/c', 'echo RUN > ..\..\..\mcp-results\r4-cmd-ran.txt & node --version > ..\..\..\mcp-results\r4-cmd-node.txt 2>&1' -WorkingDirectory (Get-Location).Path -WindowStyle Hidden -PassThru -Wait
"cmd-exit=$($p.ExitCode)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-cmd-status.txt'
