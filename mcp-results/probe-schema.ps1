$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$out = "$base\mcp-results\r4-schema.txt"
$pub = "$base\maikede-backend\node_modules\@medusajs\fulfillment\dist\schema"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('has DROP:' + ((Select-String -Path "$pub\*.js" -Pattern 'drop|DROP' -ErrorAction SilentlyContinue | Measure-Object).Count))
foreach ($t in @('fulfillment_set','location_fulfillment_set','service_zone','stock_location')) {
  $r = docker exec maikede-pg psql -U medusa -d medusa_r4_acceptance -t -A -c "select count(*) from $t" 2>&1
  $lines.Add("$t rows=" + ($r -join ' '))
}
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
