$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-dbg.txt"
$lines = New-Object System.Collections.Generic.List[string]
$h = @{ 'content-type' = 'application/json' }
$tok = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/auth/user/emailpass' -Method Post -Headers $h -Body '{"email":"accept-admin@example.test","password":"AcceptPass_2026!"}').token
$h2 = @{ 'content-type' = 'application/json'; authorization = "Bearer $tok" }
$loc = (Invoke-RestMethod -Uri 'http://127.0.0.1:9610/admin/stock-locations?limit=5' -Headers $h2).stock_locations
$lines.Add('locs=' + ($loc | ConvertTo-Json -Compress -Depth 5))
$id = $loc[0].id
$fields = 'id,name,*fulfillment_sets,*fulfillment_providers,*sales_channels'
$r = Invoke-RestMethod -Uri "http://127.0.0.1:9610/admin/stock-locations/$id`?fields=$fields" -Headers $h2
$lines.Add('loc-full=' + ($r | ConvertTo-Json -Compress -Depth 8))
$fs = Invoke-WebRequest -Uri 'http://127.0.0.1:9610/admin/fulfillment-sets?limit=5' -Headers $h2 -UseBasicParsing
$lines.Add('ffsets=' + $fs.StatusCode + ' ' + $fs.Content.Substring(0, [Math]::Min(600, $fs.Content.Length)))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
