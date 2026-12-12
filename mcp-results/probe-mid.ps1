$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$m = "$base\maikede-backend\node_modules\@medusajs\medusa\dist\api\admin"
$out = "$base\mcp-results\r4-mid.txt"
$lines = New-Object System.Collections.Generic.List[string]
$f = "$m\fulfillment-sets\[id]\service-zones\route.js"
$lines.Add('=== service-zones route snippet ===')
$txt = Get-Content -Raw -Encoding utf8 $f
$i = $txt.IndexOf('fields')
$lines.Add($txt.Substring([Math]::Max(0, $i - 1200), 2600))
$lines.Add('=== fulfillment-sets [id] route snippet (list) ===')
$t2 = Get-Content -Raw -Encoding utf8 "$m\fulfillment-sets\route.js"
$lines.Add($t2.Substring(0, [Math]::Min(3000, $t2.Length)))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
