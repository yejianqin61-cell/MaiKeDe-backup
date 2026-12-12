$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-route-probe.txt'
$lines = New-Object System.Collections.Generic.List[string]
$paths = @('/store/inquiries', '/store/reset-password', '/store/carts')
foreach ($p in $paths) {
  try {
    $r = Invoke-WebRequest -Uri ('http://127.0.0.1:9610' + $p) -UseBasicParsing -TimeoutSec 5 -Method GET
    $lines.Add("$p GET $($r.StatusCode) $($r.Content.Substring(0, [Math]::Min(160, $r.Content.Length)))")
  } catch {
    $resp = $_.Exception.Response
    if ($resp) {
      $sr = New-Object IO.StreamReader($resp.GetResponseStream())
      $body = $sr.ReadToEnd()
      $lines.Add("$p GET $([int]$resp.StatusCode) $($body.Substring(0, [Math]::Min(160, $body.Length)))")
    } else { $lines.Add("$p ERR $($_.Exception.Message)") }
  }
}
$lines | Out-File -Encoding utf8 $out
