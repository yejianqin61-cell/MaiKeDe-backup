$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$out = "$res\r4-dbg3.txt"
$lines = New-Object System.Collections.Generic.List[string]
$h = @{ 'content-type' = 'application/json' }
$tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}').token
$h2 = @{ 'content-type' = 'application/json'; authorization = "Bearer $tok" }
try {
  $r = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/admin/fulfillment-sets' -Method Post -Headers $h2 -Body '{"name":"R4 Fulfillment","type":"shipping"}' -UseBasicParsing
  $lines.Add("POST => $($r.StatusCode) " + $r.Content.Substring(0, [Math]::Min(600, $r.Content.Length)))
} catch {
  $lines.Add('POST-ERR=' + $_.Exception.Message)
  if ($_.ErrorDetails) { $lines.Add('detail=' + $_.ErrorDetails.Message) }
}
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
