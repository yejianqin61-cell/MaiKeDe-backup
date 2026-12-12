$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$res = "$base\mcp-results"
$out = "$res\r4-probe-r4.txt"
$h = @{ 'content-type' = 'application/json' }
$tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}' -TimeoutSec 10).token
$h2 = @{ authorization = "Bearer " + $tok }
$lines = New-Object System.Collections.Generic.List[string]
# does any review/question route answer at all? 404 = not mounted, 400/401 = mounted
foreach ($p in @('/store/product-reviews','/store/reviews','/store/questions','/store/products/prod_x/reviews','/admin/product-reviews','/admin/reviews','/admin/questions')) {
  try { $r = Invoke-WebRequest -Uri ("http://127.0.0.1:9610" + $p) -Headers $h2 -UseBasicParsing -TimeoutSec 10; "$p => $($r.StatusCode)" | Add-Content $out }
  catch {
    $code = 0; if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    "$p => $code" | Add-Content $out
  }
}
'--- modules dir listing (backend src/modules) ---' | Add-Content $out
(Get-ChildItem "$base\maikede-backend\apps\backend\src\modules" -Directory | Select-Object -ExpandProperty Name) | Add-Content $out
'--- latest commits ---' | Add-Content $out
(git -C $base log --oneline -3 2>&1) | Add-Content $out
