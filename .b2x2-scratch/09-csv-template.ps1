$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\09-csv-template.txt"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend"
"" | Out-File -Encoding utf8 $out
"== Product import template header constants ==" | Out-File -Append -Encoding utf8 $out
Get-ChildItem -Path ..\..\node_modules\@medusajs\product\dist -Recurse -Include *.js -ErrorAction SilentlyContinue |
  Select-String -Pattern "Product Handle,Variant Title|Variant Title" -List |
  Select-Object -First 3 Path | Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
"== schema fields the import validates ==" | Out-File -Append -Encoding utf8 $out
Get-ChildItem -Path ..\..\node_modules\@medusajs\product\dist -Recurse -Include *.js -ErrorAction SilentlyContinue |
  Select-String -Pattern "variants:.*title.*string" -List | Select-Object -First 5 Path,LineNumber |
  Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
"== b2csv export header in repo ==" | Out-File -Append -Encoding utf8 $out
Select-String -Path .\src\scripts\b2-csv-import-export.ts -Pattern "Variant|Handle,|header" | Select-Object -First 25 LineNumber,Line |
  Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
