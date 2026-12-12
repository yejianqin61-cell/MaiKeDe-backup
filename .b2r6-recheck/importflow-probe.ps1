$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\importflow-probe.txt"
$base = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows\dist"
$lines = @()
$lines += "=== files matching import in product workflows ==="
$lines += (Get-ChildItem -Path (Join-Path $base "product") -Recurse -Filter "*import*" -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Out-String)
$lines += "=== search for 'importProductsWorkflow' exports ==="
$lines += (Select-String -Path (Join-Path $base "index.js") -Pattern "import" -ErrorAction SilentlyContinue | ForEach-Object { "$($_.Filename):$($_.LineNumber): $($_.Line)" } | Out-String)
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
