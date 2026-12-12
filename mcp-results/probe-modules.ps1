$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$out = "$base\mcp-results\r4-modules.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('medusajs deps:' + ((Get-Content "$be\package.json" | Select-String -Pattern '"@medusajs/' -SimpleMatch) -join "`r`n"))
$lines.Add('root node_modules @medusajs dirs=' + ((Get-ChildItem "$base\maikede-backend\node_modules\@medusajs" -Directory -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Name) -join ','))
$lines.Add('fulfillment pkg exists=' + (Test-Path "$base\maikede-backend\node_modules\@medusajs\fulfillment"))
$lines.Add('resolved fulfillment path=' + ((Get-ChildItem "$base\maikede-backend\node_modules\@medusajs\medusa\dist\api\admin\fulfillment-sets" -File | Select-Object -ExpandProperty Name) -join ','))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
