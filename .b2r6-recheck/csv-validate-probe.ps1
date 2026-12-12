$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\csv-validate-probe.txt"
$base = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows\dist"
$lines = @()
$hits = Select-String -Path (Join-Path $base "**\*.js") -Pattern "Invalid column name" -ErrorAction SilentlyContinue
if (-not $hits) {
  $hits = Get-ChildItem -Path $base -Recurse -Filter "*.js" | Select-String -Pattern "Invalid column name"
}
$lines += (($hits | ForEach-Object { "$($_.Path):$($_.LineNumber)" }) | Out-String)
foreach ($f in ($hits | ForEach-Object { $_.Path } | Select-Object -Unique)) {
  $lines += "----- $f -----"
  $lines += (Get-Content $f -Raw)
}
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
