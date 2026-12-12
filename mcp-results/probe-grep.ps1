$base = 'C:\Users\USER\Desktop\MaikeDe'
$be = "$base\maikede-backend\apps\backend"
$res = "$base\mcp-results"
$out = "$res\r4-grep.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('== backend git greps ==')
$lines.Add(((git -C $base grep -n -i -E 'sales.channel|stock.location|fulfillment' -- 'maikede-backend/apps/backend/src' 2>&1) -join "`r`n"))
$lines.Add('== server log errors ==')
$lines.Add(((Get-Content "$res\r4-server.log" -ErrorAction SilentlyContinue | Select-String -Pattern 'error|warn' -CaseSensitive:$false | Select-Object -First 40) -join "`r`n"))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
