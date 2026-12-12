$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\admin-routes-probe.txt"
$lines = @()
$importDir = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\medusa\dist\api\admin\products\import"
$lines += "=== import route dir ==="
$lines += (Get-ChildItem -Path $importDir -Recurse -ErrorAction SilentlyContinue | ForEach-Object { $_.FullName } | Out-String)
$lines += "=== import route contents ==="
Get-ChildItem -Path $importDir -Recurse -Filter "*.js" -ErrorAction SilentlyContinue | ForEach-Object {
  $lines += "----- $($_.FullName) -----"
  $lines += (Get-Content $_.FullName -Raw)
}
$lines -join "`r`n" | Set-Content -Encoding utf8 $log
