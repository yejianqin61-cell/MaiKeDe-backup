$ErrorActionPreference = "Continue"
$out = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2xr6"
$tmp = "C:\Users\USER\Desktop\MaikeDe\.b2r6-recheck\fixtures"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null
$fixture = "C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-products-import.csv"
$hdr = (Get-Content $fixture)[0]
$meta = '"{""certification_type"":""OEKO-TEX"",""certification_number"":""IMP-1"",""title_en"":""B2X Import"",""title_zh"":""B2X Import ZH"",""description_en"":""B2X import"",""description_zh"":""B2X import ZH""}"'
$pub = "$hdr`n" + "b2xr6-imp-pub,B2X Import Published,B2X import published.,published,$meta,{{category:B2X Import Probe}},,B2X Import Published M,B2XR6-IMPPUB-M,Size,M,10`n"
$draft = "$hdr`n" + "b2xr6-imp-draft,B2X Import Draft,B2X import draft.,draft,$meta,{{category:B2X Import Probe}},,B2X Import Draft M,B2XR6-IMPDRAFT-M,Size,M,10`n"
[System.IO.File]::WriteAllText("$tmp\b2xr6-import-pub.csv", $pub, (New-Object System.Text.UTF8Encoding($false)))
[System.IO.File]::WriteAllText("$tmp\b2xr6-import-draft.csv", $draft, (New-Object System.Text.UTF8Encoding($false)))
"# header" | Set-Content -Encoding utf8 "$out\04c-fixtures.txt"
Add-Content -Encoding utf8 "$out\04c-fixtures.txt" $hdr
Add-Content -Encoding utf8 "$out\04c-fixtures.txt" "# published row"
Add-Content -Encoding utf8 "$out\04c-fixtures.txt" (Get-Content "$tmp\b2xr6-import-pub.csv" -Raw)
Add-Content -Encoding utf8 "$out\04c-fixtures.txt" "# draft row"
Add-Content -Encoding utf8 "$out\04c-fixtures.txt" (Get-Content "$tmp\b2xr6-import-draft.csv" -Raw)
