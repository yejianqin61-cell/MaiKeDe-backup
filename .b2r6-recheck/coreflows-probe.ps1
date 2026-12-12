$ErrorActionPreference = "Continue"
$base = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\node_modules\@medusajs\core-flows\dist"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\coreflows-probe.txt"
$lines = @()
$lines += "=== batch-products.js ==="
$p = Join-Path $base "product\workflows\batch-products.js"
if (Test-Path $p) { $lines += (Get-Content $p -Raw) } else { $lines += "missing $p" }
$lines += "=== import-products files ==="
$lines += (Get-ChildItem -Path $base -Recurse -Filter "*import-products*" -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Out-String)
$lines += "=== product index exports (grep) ==="
$lines += (Select-String -Path (Join-Path $base "product\workflows\index.js") -Pattern "." -ErrorAction SilentlyContinue | ForEach-Object { $_.Line } | Out-String)
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
