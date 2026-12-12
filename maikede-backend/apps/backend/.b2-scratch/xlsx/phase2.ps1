$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$ev = Join-Path $repo 'docs\tasks\phase-b2\evidence\b2xl'
$log = Join-Path $app '.b2-scratch\xlsx\phase2.log'
Set-Content -Path $log -Value "=== phase2 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $app
$env:B2_CHECK_HANDLES = '["maikede-b2xe-drift-jacket","maikede-b2xe-orbit-overshirt","maikede-b2x-kite-jacket","maikede-b2x-ember-coat"]'
Log "--- db readback utf8"
$out = (& npm exec -- medusa exec ./.b2-scratch/xlsx/check-db.ts 2>&1)
$code = $LASTEXITCODE
Log ("exit=" + $code)
$out | Out-File -FilePath (Join-Path $ev '07-db-readback-utf8.txt') -Encoding utf8
$line = ($out | Select-String -Pattern '^B2_DB_CHECK ' | Select-Object -Last 1).Line
Log ("json chars=" + ($line.Length))
$json = $line.Substring('B2_DB_CHECK '.Length) | ConvertFrom-Json
Log ("found=" + $json.found + " total=" + $json.totalProductsInDb)
foreach ($p in $json.products) {
  $cats = ($p.categories | ForEach-Object { "{0}(parent={1})" -f $_.name, $_.parent_category_id }) -join ' > '
  $skus = ($p.variants | ForEach-Object { $_.sku }) -join ','
  $currencies = ($p.variants | ForEach-Object { $_.price_set.prices | ForEach-Object { $_.currency_code } } | Sort-Object -Unique) -join '|'
  Log ("handle=" + $p.handle)
  Log ("  zh title=" + $p.metadata.title_zh + " | zh desc=" + $p.metadata.description_zh)
  Log ("  en title=" + $p.metadata.title_en)
  Log ("  cats=" + $cats)
  Log ("  skus=" + $skus)
  Log ("  price currency_code=" + [System.Text.Json.JsonSerializer]::Serialize($currencies))
}
Log "=== END phase2 ==="
