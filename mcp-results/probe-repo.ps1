$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-repo.txt"
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add('=== git log ===')
$lines.Add((git -C $base log --oneline -12 2>&1 | Out-String))
$lines.Add('=== status (short) ===')
$lines.Add((git -C $base status --short 2>&1 | Out-String))
$lines.Add('=== R-4 / review / question code hits ===')
$hits = git -C $base grep -n -i -E 'review|question' -- 'maikede-backend/apps/backend/src' 2>&1
$lines.Add(($hits | Select-Object -First 60 | Out-String))
$lines.Add('=== plan.md R-4 section ===')
$plan = Get-Content -Raw -Encoding utf8 "$base\docs\plan.md"
$idx = $plan.IndexOf('R-4')
if ($idx -ge 0) { $lines.Add($plan.Substring([Math]::Max(0,$idx-200), 2200)) } else { $lines.Add('no R-4 marker') }
($lines -join "`r`n") | Set-Content -Encoding utf8 $out
