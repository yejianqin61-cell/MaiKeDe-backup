$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.b2-scratch\xlsx\probe2.log'
Set-Content -Path $log -Value "=== probe2 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

$base = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\node_modules\@medusajs\core-flows\dist\product'
Log "--- normalize-for-import.js header keys"
Select-String -Path "$base\helpers\normalize-for-import.js" -Pattern 'Product |Variant |Collection|Categor|Sales Channel|Shipping Profile|Price |Metadata|Thumbnail|Option|Tag|Type' |
  ForEach-Object { Log ("{0}: {1}" -f $_.LineNumber, $_.Line.Trim()) }
Log "--- normalize-for-export.js metadata handling"
Select-String -Path "$base\helpers\normalize-for-export.js" -Pattern 'Product Metadata|delete res' |
  ForEach-Object { Log ("{0}: {1}" -f $_.LineNumber, $_.Line.Trim()) }
Log "--- fixture b2-products-import.csv"
$csv = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-products-import.csv'
if (Test-Path $csv) { Get-Content $csv -Encoding UTF8 | ForEach-Object { Log $_ } }
Log "=== END probe2 exit=0 ==="
