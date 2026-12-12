$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$out = "$base\mcp-results\r4-auth.txt"
$lines = New-Object System.Collections.Generic.List[string]
# is there a create-user route? look for any 'auth' api dirs in the backend and in medusa core
$lines.Add('app auth routes=' + ((Get-ChildItem "$be\src\api\auth" -Recurse -File -ErrorAction SilentlyContinue | Select-Object -ExpandProperty FullName) -join ','))
$core = "$base\maikede-backend\node_modules\@medusajs\medusa\dist\api\auth"
$lines.Add('core auth routes=' + ((Get-ChildItem $core -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'route*' } | Select-Object -ExpandProperty FullName) -join "`r`n"))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
