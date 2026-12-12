$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-code.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('=== src tree of backend (dirs under src) ===')
$lines.Add((Get-ChildItem "$base\maikede-backend\apps\backend\src" -Recurse -Directory | Select-Object -ExpandProperty FullName | ForEach-Object { $_.Replace("$base\maikede-backend\apps\backend\", '') } | Out-String))
$lines.Add('=== files matching review/question/qa ===')
$lines.Add((Get-ChildItem "$base\maikede-backend\apps\backend\src" -Recurse -File | Where-Object { $_.Name -match 'review|question|qa' } | Select-Object -ExpandProperty FullName | Out-String))
$lines.Add('=== storefront dirs ===')
$sf = Get-ChildItem "$base\maikede-backend\apps" -Directory | Select-Object -ExpandProperty Name
$lines.Add(($sf -join ', '))
$lines.Add('=== migration files touching review/question ===')
$lines.Add((Get-ChildItem "$base\maikede-backend\apps\backend\src\modules" -Recurse -File | Select-Object -ExpandProperty FullName | ForEach-Object { $_.Replace("$base\maikede-backend\apps\backend\", '') } | Out-String))
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
