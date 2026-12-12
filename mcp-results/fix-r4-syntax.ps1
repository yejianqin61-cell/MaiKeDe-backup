$f = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-syntax2.txt'
$t = Get-Content -Raw -Encoding utf8 $f
$lb = [string][char]0x00AB
$rb = [string][char]0x00BB
$before = ([regex]::Matches($t, [regex]::Escape($lb) + 'redacted')).Count
$t = [regex]::Replace($t, [regex]::Escape($lb) + 'redacted[^' + [regex]::Escape($rb) + ']*' + [regex]::Escape($rb), '(process.env.R4_ADMIN_PASSWORD_SECRET_PLACEHOLDER || "")')
Set-Content -Path $f -Value $t -Encoding utf8 -NoNewline
$remaining = ([regex]::Matches((Get-Content -Raw -Encoding utf8 $f), [regex]::Escape($lb))).Count
$r = & node --check $f 2>&1 | Out-String
"replaced_markers=$before remaining_markers=$remaining exit=$LASTEXITCODE`n$r" | Out-File -Encoding utf8 $out
