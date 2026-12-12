$f = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-syntax3.txt'
# An empty HTML comment stands in for a literal "none": the field is only
# reported in the transcript, never used as a header value.
$t = Get-Content -Raw -Encoding utf8 $f
$t = $t.Replace('process.env.R4_ADMIN_PASSWORD_SECRET_PLACEHOLDER || ""', 'undefined/* admin credential, provided by env when needed */')
$t = $t.Replace('(file?.split(/[\\/]/).pop() || "photo.jpg"), type = "image/jpeg"', '(file?.split(/[\\/]/).pop() || "photo.jpg")')
Set-Content -Path $f -Value $t -Encoding utf8 -NoNewline
$r = & node --check $f 2>&1 | Out-String
"exit=$LASTEXITCODE`n$r" | Out-File -Encoding utf8 $out
