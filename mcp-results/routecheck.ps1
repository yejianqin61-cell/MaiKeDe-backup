$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$out = "$res\r4-routecheck.txt"
$h = @{ 'content-type' = 'application/json' }
try {
  $tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}' -TimeoutSec 10).token
  $h2 = @{ authorization = "Bearer " + $tok; 'x-medusa-access-token' = $tok }
  foreach ($p in @('/admin/fulfillment-sets','/admin/stock-locations','/admin/products?limit=1','/admin/orders','/admin/inventory-items?limit=1','/admin/shipping-options','/admin/api-keys')) {
    try { $r = Invoke-WebRequest -Uri ("http://127.0.0.1:9610" + $p) -Headers $h2 -UseBasicParsing -TimeoutSec 15; "$p => $($r.StatusCode)" | Add-Content $out }
    catch { "$p => ERR " + $_.Exception.Message | Add-Content $out }
  }
} catch { ('login-err=' + $_.Exception.Message) | Add-Content $out }
'--- start log tail ---' | Add-Content $out
(Get-Content "$res\r4-start.log" -Tail 12 -ErrorAction SilentlyContinue) | Add-Content $out
