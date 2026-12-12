$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$tmp = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\fixtures"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$log = "$out\04b-import-run.txt"
$base = "http://localhost:9100"
"# run $(Get-Date -Format o)" | Set-Content -Encoding utf8 $log
$body = '{"email":"b2xr6-recheck@example.invalid","password":"B2xR6-Recheck-2026"}'
$auth = Invoke-RestMethod -Method Post -Uri "$base/auth/user/emailpass" -ContentType "application/json" -Body $body -TimeoutSec 20
$tok = $auth.token
$H = @{ Authorization = "Bearer $tok" }
"# token acquired: $([bool]$tok)" | Add-Content -Encoding utf8 $log

$catId = $null
$list = Invoke-RestMethod -Method Get -Uri "$base/admin/product-categories?q=B2X%20Import%20Probe&limit=20" -Headers $H
foreach ($c in $list.product_categories) { if ($c.name -eq "B2X Import Probe") { $catId = $c.id } }
if (-not $catId) {
  $cat = Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories" -Headers $H -ContentType "application/json" -Body '{"name":"B2X Import Probe","is_active":true,"is_internal":false}'
  $catId = $cat.product_category.id
}
Invoke-RestMethod -Method Post -Uri "$base/admin/product-categories/$catId" -Headers $H -ContentType "application/json" -Body '{"metadata":{"required_certifications":["OEKO-TEX"]}}' | Out-Null
$verify = Invoke-RestMethod -Method Get -Uri "$base/admin/product-categories/$catId" -Headers $H
"# rule category: $catId metadata=$($verify.product_category.metadata | ConvertTo-Json -Compress)" | Add-Content -Encoding utf8 $log

$hdr = "Product Handle,Product Title,Product Description,Product Status,Product Category 1,Product Category 2,Variant Title,Variant SKU,Variant Option 1 Name,Variant Option 1 Value,Variant Price USD"
$pub = "$hdr`n" + "b2xr6-imp-pub,B2X Import Published,B2X import published.,published,$catId,,B2X Import Published M,B2XR6-IMPPUB-M,Size,M,10`n"
$draft = "$hdr`n" + "b2xr6-imp-draft,B2X Import Draft,B2X import draft.,draft,$catId,,B2X Import Draft M,B2XR6-IMPDRAFT-M,Size,M,10`n"
[System.IO.File]::WriteAllText("$tmp\b2xr6-import-pub.csv", $pub, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText("$tmp\b2xr6-import-draft.csv", $draft, (New-Object System.Text.UTF8Encoding($false)))
Copy-Item -Force "$tmp\b2xr6-import-pub.csv" "$out\fixture-import-published.csv"
Copy-Item -Force "$tmp\b2xr6-import-draft.csv" "$out\fixture-import-draft.csv"
"# fixtures written (category id $catId, no metadata column, native template columns)" | Add-Content -Encoding utf8 $log

function Import-Row($label, $file, $handle) {
  $r = & curl.exe -s --max-time 30 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import" -H "Authorization: Bearer $tok" -F "file=@$file;type=text/csv"
  "# $label import: $($r -join ' ')" | Add-Content -Encoding utf8 $log
  $text = $r -join " "
  if ($text -match '"transaction_id"\s*:\s*"([^"]+)"') {
    $tid = $matches[1]
    $c = & curl.exe -s --max-time 20 -w "|HTTP_STATUS:%{http_code}" -X POST "$base/admin/products/import/$tid/confirm" -H "Authorization: Bearer $tok" -H "content-type: application/json" --data "{}"
    "# $label confirm: $($c -join ' ')" | Add-Content -Encoding utf8 $log
    Start-Sleep -Seconds 12
    $p = & curl.exe -s --max-time 20 "$base/admin/products?handle=$handle&limit=5" -H "Authorization: Bearer $tok"
    "# $label lookup after import: $($p -join ' ')" | Add-Content -Encoding utf8 $log
  }
}

Import-Row "published-row" "$tmp\b2xr6-import-pub.csv" "b2xr6-imp-pub"
$notes = & curl.exe -s --max-time 20 "$base/admin/notifications?limit=3" -H "Authorization: Bearer $tok"
"# notifications: $($notes -join ' ')" | Add-Content -Encoding utf8 $log
Import-Row "draft-control" "$tmp\b2xr6-import-draft.csv" "b2xr6-imp-draft"

foreach ($h in @("b2xr6-imp-pub", "b2xr6-imp-draft")) {
  $p = Invoke-RestMethod -Method Get -Uri "$base/admin/products?handle=$h&limit=5" -Headers $H
  foreach ($prod in $p.products) {
    & curl.exe -s --max-time 20 -o NUL -X DELETE "$base/admin/products/$($prod.id)" -H "Authorization: Bearer $tok"
    "# deleted $h" | Add-Content -Encoding utf8 $log
  }
}
Invoke-RestMethod -Method Delete -Uri "$base/admin/product-categories/$catId" -Headers $H | Out-Null
"# deleted rule category $catId" | Add-Content -Encoding utf8 $log
"# done $(Get-Date -Format o)" | Add-Content -Encoding utf8 $log
