$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$log = "$out\09b-admin-save-body.txt"
$base = "http://localhost:9100"
"# run $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}' -TimeoutSec 20
$tok = $auth.token
$H = @{ Authorization = "Bearer $tok"; "content-type" = "application/json" }
$stamp = Get-Date -Format "HHmmss"
$body = "{`"status`":`"draft`",`"title`":`"B2X UI debug $stamp`",`"handle`":`"b2xr6-ui-debug-$stamp`"}"
$r = & curl.exe -s --max-time 20 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products?fields=id,title,status,handle,categories.id,categories.name,variants.id,*variants.calculated_price,*variants.inventory_quantity" -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "$body"
"# create with product-page fields: $($r -join ' ')" | Add-Content -Encoding utf8 $log
$r2 = & curl.exe -s --max-time 20 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products?fields=id,title,status,handle" -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "{`"status`":`"draft`",`"title`":`"B2X UI debug2 $stamp`",`"handle`":`"b2xr6-ui-debug2-$stamp`"}"
"# create with plain fields: $($r2 -join ' ')" | Add-Content -Encoding utf8 $log
foreach ($h in @("b2xr6-ui-debug-$stamp", "b2xr6-ui-debug2-$stamp")) {
  $p = Invoke-RestMethod -Method Get -Uri "$base/admin/products?handle=$h&limit=5" -Headers $H
  foreach ($prod in $p.products) { & curl.exe -s --max-time 20 -o NUL -X DELETE "$base/admin/products/$($prod.id)" -H "Authorization: Bearer $tok" }
}
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
