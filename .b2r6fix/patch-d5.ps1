$path = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.b2r6fix-scratch\r6fix-api.mjs'
$content = Get-Content -Raw -Encoding utf8 $path
$content = $content.Replace('.includes(importPublished)', '.includes("b2r6fix-imp-published.csv")')
Set-Content -Path $path -Value $content -Encoding utf8 -NoNewline
Select-String -Path $path -Pattern 'b2r6fix-imp-published.csv' | ForEach-Object { $_.Line.Trim() }
