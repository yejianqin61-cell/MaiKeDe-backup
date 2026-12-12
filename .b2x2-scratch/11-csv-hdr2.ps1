$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\11-csv-hdr2.txt"
Set-Location "C:\Users\USER\Desktop\MaikeDe\maikede-backend"
"" | Out-File -Encoding utf8 $out
"== files mentioning 'Variant Title' ==" | Out-File -Append -Encoding utf8 $out
$hits = Get-ChildItem -Path .\node_modules\@medusajs -Recurse -Include *.js,*.ts -ErrorAction SilentlyContinue |
  Select-String -Pattern "Variant Title" -List | Select-Object -First 6 Path,LineNumber
$hits | Format-Table -AutoSize -Wrap | Out-File -Append -Encoding utf8 $out
if ($hits) {
  $h = $hits[0]
  "FILE: $($h.Path) line $($h.LineNumber)" | Out-File -Append -Encoding utf8 $out
  $lines = Get-Content $h.Path
  $start = [Math]::Max(0, $h.LineNumber - 2)
  $lines[$start..([Math]::Min($lines.Count - 1, $h.LineNumber + 30))] | Out-File -Append -Encoding utf8 $out
}
