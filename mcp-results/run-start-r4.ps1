$src = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\start-r4-server.ps1'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-live.txt'
$c = Get-Content -Raw -Encoding utf8 $src
$lines = $c -split "`r?`n"
$lines = $lines | ForEach-Object {
  if ($_ -match '^\$pass\s*=') { '$pass = $u.UserInfo' } else { $_ }
}
($lines -join "`r`n") | Set-Content -Path $src -Encoding utf8 -NoNewline
$r = & powershell -NoProfile -ExecutionPolicy Bypass -File $src 2>&1 | Out-String
$r | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-live-run.txt'
