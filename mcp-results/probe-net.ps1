$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-net.txt'
$lines = New-Object System.Collections.Generic.List[string]
try {
  $res = Resolve-DnsName 127.0.0.1 -Type A -ErrorAction Stop | Select-Object -First 3 | Out-String
  $lines.Add('[dns127] ' + ($res -replace "`r?`n", ' | '))
} catch { $lines.Add('[dns127][ERR] ' + $_.Exception.Message) }
try {
  $res2 = Resolve-DnsName localhost -Type A -ErrorAction Stop | Select-Object -First 5 | Out-String
  $lines.Add('[dnslocalhost] ' + ($res2 -replace "`r?`n", ' | '))
} catch { $lines.Add('[dnslocalhost][ERR] ' + $_.Exception.Message) }
# A tiny TCP connect via .NET to a listening port and a closed port
foreach ($port in 55435, 9610, 1) {
  try { $t = New-Object Net.Sockets.TcpClient; $t.Connect([Net.IPAddress]::Parse('127.0.0.1'), $port); $lines.Add("tcp=$port open"); $t.Close() } catch { $lines.Add("tcp=$port fail " + $_.Exception.Message) }
}
# Edge resolved? show hosts file lines mentioning localhost
$hosts = Get-Content 'C:\Windows\System32\drivers\etc\hosts' -ErrorAction SilentlyContinue | Where-Object { $_ -match '^\s*\d' -and $_ -match 'localhost' }
$lines.Add('[hosts-localhost] ' + ($hosts -join ' | '))
$lines | Out-File -Encoding utf8 $out
"done" | Out-File -Append -Encoding utf8 $out
