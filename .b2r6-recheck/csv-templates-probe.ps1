$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\csv-templates-probe.txt"
$base = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows\dist"
$lines = @()
$lines += "=== normalize csv steps ==="
$lines += (Get-ChildItem -Path $base -Recurse -Filter "*normalize-csv*" | ForEach-Object { $_.FullName } | Out-String)
Get-ChildItem -Path $base -Recurse -Filter "*normalize-csv*.js" | ForEach-Object {
  $lines += "----- $($_.FullName) -----"
  $lines += (Get-Content $_.FullName -Raw)
}
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
