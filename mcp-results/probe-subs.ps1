$base = 'C:\Users\USER\Desktop\MaikeDe'
$m = "$base\maikede-backend\node_modules\@medusajs\medusa\dist"
$out = "$base\mcp-results\r4-subs.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('link dirs=' + ((Get-ChildItem "$m\links" -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ' ; '))
$lines.Add('fulfillment link files=' + ((Get-ChildItem "$m\links\fulfillment" -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -eq '.js' } | Select-Object -ExpandProperty FullName | ForEach-Object { $_.Replace("$m\links\fulfillment\", '') }) -join ' ; '))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
