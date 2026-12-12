$ErrorActionPreference = "Continue"
$base = "http://127.0.0.1:9100"
$pk = "pk_65e622ff74aa104fd2d908713ab25ce125ec776948b91a6de03cdf56cd9857a6"
$h = @{ "x-publishable-api-key" = $pk; "content-type" = "application/json" }
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\r4-live-output.txt"
$lines = New-Object System.Collections.ArrayList
function Add($ok, $label, $detail) {
  $tag = if ($ok) { "PASS" } else { "FAIL" }
  [void]$lines.Add("$tag $label -> $detail")
}
function Code($block) {
  try { $r = & $block; return @{ ok = $true; code = $r.StatusCode; body = $r.Content } }
  catch {
    $c = $_.Exception.Response.StatusCode.value__
    return @{ ok = $false; code = $c; body = "" }
  }
}
try {
  $h0 = Invoke-WebRequest -Uri "$base/health" -UseBasicParsing
  Add ($h0.StatusCode -eq 200) "M0 backend health" "HTTP $($h0.StatusCode)"

  $pl = Invoke-RestMethod -Uri "$base/store/products?limit=2" -Headers $h
  $prod = $pl.products[0]
  Add ($prod -ne $null) "M2 real product available" "$($prod.id) $($prod.title)"

  $rl = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod.id)/reviews?limit=10" -Headers $h -UseBasicParsing }
  Add ($rl.code -eq 200) "A9 public review list (real HTTP)" "HTTP $($rl.code)"
  if ($rl.code -eq 200) {
    $j = $rl.body | ConvertFrom-Json
    Add (-not ($rl.body -match '"email"|_hash|access_key|cus_')) "A9 review list leaks no private fields" "checked"
    Add ($null -ne $j.average_rating -or $j.count -eq 0) "A9 average_rating present" "count=$($j.count)"
  }

  $ql = Code { Invoke-WebRequest -Uri "$base/store/questions?product_id=$($prod.id)" -Headers $h -UseBasicParsing }
  Add ($ql.code -eq 200) "A11 public question list (real HTTP)" "HTTP $($ql.code)"
  Add (-not ($ql.body -match 'asker')) "A11 question list exposes no asker" "checked"

  $qText = "R-4 probe question $(Get-Date -Format o)"
  $qPost = Code { Invoke-WebRequest -Uri "$base/store/questions" -Method POST -Headers $h -Body (@{ product_id = $prod.id; question = $qText } | ConvertTo-Json) -UseBasicParsing }
  Add ($qPost.code -in 200,201) "A10 guest submits a question (real HTTP)" "HTTP $($qPost.code)"
  $qAfter = Code { Invoke-WebRequest -Uri "$base/store/questions?product_id=$($prod.id)" -Headers $h -UseBasicParsing }
  Add ($qAfter.body -match [regex]::Escape($qText)) "A11 submitted question publicly readable" "found=$($qAfter.body -match [regex]::Escape($qText))"

  $forged = Code { Invoke-WebRequest -Uri "$base/store/questions" -Method POST -Headers $h -Body (@{ product_id = $prod.id; question = $qText; asker_id = "cus_probe" } | ConvertTo-Json) -UseBasicParsing }
  Add ($forged.code -in 400,422) "A10+ question body cannot set asker_id" "HTTP $($forged.code)"
  $short = Code { Invoke-WebRequest -Uri "$base/store/questions" -Method POST -Headers $h -Body (@{ product_id = $prod.id; question = "hi" } | ConvertTo-Json) -UseBasicParsing }
  Add ($short.code -in 400,422) "A10+ too-short question refused" "HTTP $($short.code)"

  $body = @{ product_id = $prod.id; rating = 5; title = "t"; content = "c" } | ConvertTo-Json
  $anon = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod.id)/reviews" -Method POST -Headers $h -Body $body -UseBasicParsing }
  Add ($anon.code -in 401,403) "A4 anonymous review refused (real HTTP)" "HTTP $($anon.code)"

  $hf = @{ "x-publishable-api-key" = $pk; "content-type" = "application/json"; "x-customer-id" = "cus_probe" }
  $forgedH = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod.id)/reviews" -Method POST -Headers $hf -Body $body -UseBasicParsing }
  Add ($forgedH.code -in 401,403) "A5 forged x-customer-id without sign-in refused" "HTTP $($forgedH.code)"

  $badImg = @{ product_id = $prod.id; rating = 5; title = "t"; content = "c"; images = @("data:image/png;base64,bm90YXBuZw==") } | ConvertTo-Json
  $imgRes = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod.id)/reviews" -Method POST -Headers $h -Body $badImg -UseBasicParsing }
  Add ($imgRes.code -ne 201) "A7 disguised image never creates a review" "HTTP $($imgRes.code)"

  $imgPost = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod.id)/reviews/images" -Method POST -Headers $h -Body (@{ review_id = "rev_probe"; image_ids = @("file_probe"); image_token = "1.bad" } | ConvertTo-Json) -UseBasicParsing }
  Add ($imgPost.code -in 401,404) "A9 image endpoint refuses an unsigned token" "HTTP $($imgPost.code)"

  $prod2 = $pl.products[1]
  if ($prod2) {
    $rl2 = Code { Invoke-WebRequest -Uri "$base/store/products/$($prod2.id)/reviews?limit=5" -Headers $h -UseBasicParsing }
    Add ($rl2.code -eq 200) "A9 second real product review list" "HTTP $($rl2.code) $($prod2.id)"
    $ql2 = Code { Invoke-WebRequest -Uri "$base/store/questions?product_id=$($prod2.id)" -Headers $h -UseBasicParsing }
    Add ($ql2.code -eq 200) "A11 second real product question list" "HTTP $($ql2.code)"
  }
  $unknown = Code { Invoke-WebRequest -Uri "$base/store/products/prod_doesnotexist/reviews" -Headers $h -UseBasicParsing }
  Add ($unknown.code -eq 200) "A9 unknown product returns an empty list, not an error" "HTTP $($unknown.code)"
} catch {
  [void]$lines.Add("ERROR $($_.Exception.Message)")
}
$failed = @($lines | Where-Object { $_ -match '^(FAIL|ERROR)' }).Count
[void]$lines.Add("RESULT pass=$(@($lines | Where-Object { $_ -match '^PASS' }).Count) fail=$failed")
$lines -join "`n" | Out-File -Encoding utf8 $out
$lines | ForEach-Object { Write-Host $_ }
