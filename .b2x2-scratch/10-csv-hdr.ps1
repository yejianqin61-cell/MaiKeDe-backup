$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\10-csv-hdr.txt"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend"
"" | Out-File -Encoding utf8 $out
"== files mentioning 'Product Handle' ==" | Out-File -Append -Encoding utf8 $out
Get-ChildItem -Path .\node_modules\@medusajs\product\dist -Recurse -Include *.js -ErrorAction SilentlyContinue |
  Select-String -Pattern "Product Handle" -List | Select-Object -First 8 Path,LineNumber |
  Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
"== context of the header definition ==" | Out-File -Append -Encoding utf8 $out
$hit = Get-ChildItem -Path .\node_modules\@medusajs\product\dist -Recurse -Include *.js -ErrorAction SilentlyContinue |
  Select-String -Pattern "Product Handle" -List | Select-Object -First 1
if ($hit) {
  $lines = Get-Content $hit.Path
  $start = [Math]::Max(0, $hit.LineNumber - 3)
  $lines[$start..([Math]::Min($lines.Count - 1, $hit.LineNumber + 12))] | Out-File -Append -Encoding utf8 $out
  "FILE: $($hit.Path)" | Out-File -Append -Encoding utf8 $out
}
