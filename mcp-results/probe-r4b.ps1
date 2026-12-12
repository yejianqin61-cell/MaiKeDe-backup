$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-env.txt'
$lines = New-Object System.Collections.Generic.List[string]
function T($label, $script) { try { $r = & $script 2>&1 | Out-String; $lines.Add("[$label] " + ($r.Trim())) } catch { $lines.Add("[$label][ERR] " + $_.Exception.Message) } }
$base = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend'
T 'node-version' { node -v }
T 'pg-port' { (Test-NetConnection -ComputerName 127.0.0.1 -Port 5432 -InformationLevel Quiet) }
$lines | Out-File -Encoding utf8 $out
