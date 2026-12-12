$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-probe3.txt'
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('ps-host=' + $PSVersionTable.PSVersion.ToString())
$lines.Add('node-path=' + (Get-Command node).Source)
$lines.Add('node-version=' + (& node --version))
$p = Get-Process -Name msedge -ErrorAction SilentlyContinue
$lines.Add('edge-pids=' + (($p | ForEach-Object { $_.Id }) -join ','))
$cn = Get-NetTCPConnection -LocalPort 55435 -ErrorAction SilentlyContinue | Select-Object -First 3
$lines.Add('conn55435=' + (($cn | ForEach-Object { "$($_.LocalAddress)->$($_.RemoteAddress) $($_.State)" }) -join ' | '))
try { $t = New-Object Net.Sockets.TcpClient; $t.Connect('127.0.0.1', 55435); $lines.Add('tcp55435=open'); $t.Close() } catch { $lines.Add('tcp55435=fail ' + $_.Exception.Message) }
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
