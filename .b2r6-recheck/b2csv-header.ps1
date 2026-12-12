$ErrorActionPreference = "Continue"
$log = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\b2csv-header.txt"
$f = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\src\scripts\b2-csv-import-export.ts"
Select-String -Path $f -Pattern "Product Handle|Variant Option|Product Status|Product Category|Product Metadata|columns" -Context 1,2 | ForEach-Object { $_.Line } | Set-Content -Encoding utf8 $log
Add-Content -Encoding utf8 $log "=== head 80 lines ==="
Get-Content $f -TotalCount 90 | Add-Content -Encoding utf8 $log
