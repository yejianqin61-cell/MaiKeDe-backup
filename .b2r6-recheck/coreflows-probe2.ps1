$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\coreflows-probe2.txt"
$lines = @()
$lines += "=== find core-flows package.json ==="
$cands = @(
 "C:\Users\USER\Desktop\MaikeDe\node_modules\@medusajs\core-flows",
 "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows",
 "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\node_modules\@medusajs\core-flows"
)
foreach ($c in $cands) { $lines += "$c exists=$(Test-Path $c)" }
$lines += "=== find batch-products*.js anywhere under repo node_modules ==="
$lines += (Get-ChildItem -Path "C:\Users\USER\Desktop\MaikeDe" -Recurse -Filter "batch-products*.js" -ErrorAction SilentlyContinue | Where-Object { $_.FullName -like "*core-flows*" } | ForEach-Object { $_.FullName } | Out-String)
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
