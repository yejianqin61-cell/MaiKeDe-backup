$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$m = "$base\maikede-backend\node_modules\@medusajs\framework\dist"
$out = "$base\mcp-results\r4-fw.txt"
$lines = New-Object System.Collections.Generic.List[string]
$hits = Get-ChildItem $m -Recurse -File -Filter '*.js' | Select-String -Pattern 'defaultModules|default_modules|registerDefaults|@medusajs/fulfillment\b' -List | Select-Object -First 20
foreach ($h in $hits) { $lines.Add($h.Path.Replace($m, '')) }
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
