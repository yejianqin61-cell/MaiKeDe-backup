$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-syntax.txt'
$f = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs'
node --check $f *> $out
"exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
