$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$out = "$res\r4-dbg4.txt"
$lines = New-Object System.Collections.Generic.List[string]
$h = @{ 'content-type' = 'application/json' }
$tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}').token
$h2 = @{ authorization = "Bearer $tok" }
function G($p) {
  try { $r = Invoke-WebRequest -Uri ("http://127.0.0.1:9610" + $p) -Headers $h2 -UseBasicParsing; "$p => $($r.StatusCode) " + $r.Content.Substring(0, [Math]::Min(1500, $r.Content.Length)) }
  catch { "$p => ERR " + $_.Exception.Message }
}
$lines.Add((G '/admin/fulfillment-sets'))
$lines.Add((G '/admin/fulfillment-sets?limit=3&fields=id,name,type,*service_zones'))
$lines.Add((G '/admin/stock-locations?limit=3&fields=id,name,+fulfillment_sets.id,+fulfillment_providers.id'))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
