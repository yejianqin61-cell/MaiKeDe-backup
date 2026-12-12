$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$out = "$res\r4-dbg2.txt"
$lines = New-Object System.Collections.Generic.List[string]
$h = @{ 'content-type' = 'application/json' }
$tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}').token
$h2 = @{ 'content-type' = 'application/json'; authorization = "Bearer $tok" }
function Post($p, $b) {
  try { $r = Invoke-WebRequest -Uri ("http://127.0.0.1:9610" + $p) -Method Post -Headers $h2 -Body $b -UseBasicParsing; "$p => $($r.StatusCode) " + $r.Content.Substring(0, [Math]::Min(400, $r.Content.Length)) }
  catch { $resp = $_.Exception.Response; $sr = New-Object System.IO.StreamReader($resp.GetResponseStream()); "$p => $([int]$resp.StatusCode) " + $sr.ReadToEnd().Substring(0, 400) }
}
$lines.Add((Post '/admin/fulfillment-sets' '{"name":"R4 Fulfillment","type":"shipping"}'))
$id = ''
$fs = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/admin/fulfillment-sets?limit=3' -Headers $h2 -UseBasicParsing
$lines.Add('ffsets=' + $fs.StatusCode + ' ' + $fs.Content.Substring(0, [Math]::Min(500, $fs.Content.Length)))
$obj = $fs.Content | ConvertFrom-Json
if ($obj.fulfillment_sets.Count -gt 0) { $id = $obj.fulfillment_sets[0].id }
$lines.Add('id=' + $id)
if ($id) { $lines.Add((Post "/admin/fulfillment-sets/$id/service-zones" '{"name":"US zone","geo_zones":[{"type":"country","country_code":"us"}]}')) }
$lines.Add((Post '/admin/stock-locations/sloc_01M8RE793VEKPG7VVRQVJRN549/sales-channels' '{"add":["sc_01M8RDNZ37JQ8B26CE9MP225XC"]}'))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
