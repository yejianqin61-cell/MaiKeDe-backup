$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\imports-routes-probe.txt"
$lines = @()
$dir = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\medusa\dist\api\admin\products"
$lines += "=== dirs under products ==="
$lines += (Get-ChildItem -Path $dir -Directory | ForEach-Object { $_.Name } | Out-String)
foreach ($name in @("imports")) {
  $p = Join-Path $dir $name
  if (Test-Path $p) {
    $lines += "=== $name tree ==="
    $lines += (Get-ChildItem -Path $p -Recurse -Filter "route.js" | ForEach-Object { $_.FullName } | Out-String)
    Get-ChildItem -Path $p -Recurse -Filter "route.js" | ForEach-Object {
      $lines += "----- $($_.FullName) -----"
      $lines += (Get-Content $_.FullName -Raw)
    }
  }
}
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
