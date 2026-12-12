$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$tmp = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\fixtures"
$log = "$out\04b-probe.txt"
$base = "http://localhost:9100"
"# run $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$body = '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}'
$auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body $body -TimeoutSec 20
$tok = $auth.token
"# token acquired: $([bool]$tok)" | Add-Content -Encoding utf8 $log
$H = "Authorization: Bearer $tok"

$cat = & curl.exe -s --max-time 20 -X POST "$base/admin/product-categories" -H $H -H "content-type: application/json" --data '{"name":"B2X Import Probe","is_active":true,"is_internal":false}' | ConvertFrom-Json
$catId = $cat.product_category.id
& curl.exe -s --max-time 20 -o NUL -X POST "$base/admin/product-categories/$catId" -H $H -H "content-type: application/json" --data '{"metadata":{"required_certifications":["OEKO-TEX"]}}'
"# rule category: $catId required_certifications=[OEKO-TEX]" | Add-Content -Encoding utf8 $log

function Import-Row($label, $file, $handle) {
  $r = & curl.exe -s --max-time 30 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import" -H $H -F "file=@$file;type=text/csv"
  $text = ($r -join " ")
  "# $label import: $text" | Add-Content -Encoding utf8 $log
  if ($text -match '"transaction_id"\s*:\s*"([^"]+)"') {
    $tid = $matches[1]
    $c = & curl.exe -s --max-time 20 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import/$tid/confirm" -H $H -H "content-type: application/json" --data "{}"
    "# $label confirm: $($c -join ' ')" | Add-Content -Encoding utf8 $log
    Start-Sleep -Seconds 12
    $p = & curl.exe -s --max-time 20 "$base/admin/products?handle=$handle&limit=5" -H $H
    "# $label lookup after import: $($p -join ' ')" | Add-Content -Encoding utf8 $log
  }
}

Import-Row "published-row" "$tmp\b2xr6-import-pub.csv" "b2xr6-imp-pub"
$notes = & curl.exe -s --max-time 20 "$base/admin/notifications?limit=5" -H $H
"# notifications: $($notes -join ' ')" | Add-Content -Encoding utf8 $log
Import-Row "draft-control" "$tmp\b2xr6-import-draft.csv" "b2xr6-imp-draft"

foreach ($h in @("b2xr6-imp-pub", "b2xr6-imp-draft")) {
  $p = (& curl.exe -s --max-time 20 "$base/admin/products?handle=$h&limit=5" -H $H) -join "`n" | ConvertFrom-Json
  foreach ($prod in $p.products) {
    $d = & curl.exe -s --max-time 20 -o NUL -w "%{http_code}" -X DELETE "$base/admin/products/$($prod.id)" -H $H
    "# deleted $h -> $d" | Add-Content -Encoding utf8 $log
  }
}
$d2 = & curl.exe -s --max-time 20 -o NUL -w "%{http_code}" -X DELETE "$base/admin/product-categories/$catId" -H $H
"# deleted rule category -> $d2" | Add-Content -Encoding utf8 $log
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
