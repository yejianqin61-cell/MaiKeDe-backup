$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend"
$out = "$base\mcp-results\r4-api-maps.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('service-zones dirs=' + ((Get-ChildItem "$be\node_modules\@medusajs\medusa\dist\api\admin" -Recurse -Directory -Filter 'service-zone*' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName | ForEach-Object { $_.Replace("$be\node_modules\@medusajs\medusa\dist\api\", '') }) -join ' ; '))
$lines.Add('fulfillment-sets dirs=' + ((Get-ChildItem "$be\node_modules\@medusajs\medusa\dist\api\admin" -Recurse -Directory -Filter 'fulfillment-set*' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName | ForEach-Object { $_.Replace("$be\node_modules\@medusajs\medusa\dist\api\", '') }) -join ' ; '))
$lines.Add('regions:' + ((docker exec maikede-pg psql -U medusa -d medusa_r4_acceptance -t -A -F '|' -c 'select id, name from region' 2>&1) -join ','))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
