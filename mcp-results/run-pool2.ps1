$src = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\probe-pool2.ps1'
$lines = Get-Content $src -Encoding utf8
$fixed = $lines | ForEach-Object {
  if ($_ -match '^\$pw\s*=') { '$pw = ([uri]$env:DATABASE_URL).UserInfo.Split(":")[1]' } else { $_ }
}
($fixed -join "`r`n") | Set-Content -Path $src -Encoding utf8 -NoNewline
& powershell -NoProfile -ExecutionPolicy Bypass -File $src
