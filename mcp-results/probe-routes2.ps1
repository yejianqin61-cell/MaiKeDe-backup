$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-route-probe2.txt'
$lines = New-Object System.Collections.Generic.List<string>
$paths = @('/store/inquiries', '/store/reset-password', '/store/internal/route-matrix-xyz')
foreach ($p in $paths) {
  $code = & curl.exe -s -o NUL -w '%{http_code}' ("http://127.0.0.1:9610" + $p)
  $lines.Add("$p -> $code")
}
$lines | Out-File -Encoding utf8 $out
