$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$src = "$base\mcp-results\r4-boot.txt"
$dst = "$base\mcp-results\r4-boot-plain.txt"
if (Test-Path $src) {
  $t = Get-Content -Raw -Encoding Unicode $src
  if (-not $t -or $t.Length -lt 10) { $t = Get-Content -Raw -Encoding utf8 $src }
  $t | Set-Content -Encoding utf8 $dst
} else { 'missing boot log' | Set-Content $dst }
