$base = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$base\mcp-results\r4-head.txt"
git -C $base log --oneline -2 2>&1 | Out-File -Encoding utf8 $out
git -C $base show --stat --oneline HEAD 2>&1 | Out-File -Append -Encoding utf8 $out
git -C $base status --short 2>&1 | Select-String -Pattern 'phase-b2/(r4|evidence/b2r4)' | Out-File -Append -Encoding utf8 $out
