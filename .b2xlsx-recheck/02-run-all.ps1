$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$outDir = Join-Path $root ".b2xlsx-recheck"
$backend = Join-Path $root "maikede-backend\apps\backend"
$log = Join-Path $outDir "02-run-log.txt"
New-Item -ItemType Directory -Force -Path (Join-Path $outDir "fixtures") | Out-Null
function Log($s) { Add-Content -Path $log -Value $s -Encoding UTF8 }
function RunMedusa($script, $logFile) {
  cmd /c "npm exec -- medusa exec $script > `"$outDir\$logFile`" 2>&1"
  return $LASTEXITCODE
}
function ShowSummary($logFile, $tag) {
  if (-not (Test-Path (Join-Path $outDir $logFile))) { Log ("$tag log missing"); return }
  Get-Content (Join-Path $outDir $logFile) -Encoding UTF8 | Select-String -Pattern "B2_SUMMARY|B2 xlsx decoded|B2 import:|Error|AssertionError|no worksheet|Product handle is required" | Select-Object -First 12 | ForEach-Object { Log ("  " + $_.Line) }
}
Set-Content -Path $log -Value ("start " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")) -Encoding UTF8
Set-Location $backend

$probe = Join-Path $backend "src\scripts\b2x-recheck-dump.ts"
Copy-Item -Path (Join-Path $outDir "readback.ts") -Destination $probe -Force

Log "== S0 baseline dump =="
$env:READBACK_OUT = Join-Path $outDir "s0-baseline.json"
Remove-Item Env:READBACK_HANDLES -ErrorAction SilentlyContinue
$code = RunMedusa "./src/scripts/b2x-recheck-dump.ts" "s0-baseline.log"
Log ("S0 exit=" + $code)
if (-not (Test-Path $env:READBACK_OUT)) { Log "ABORT no baseline"; Remove-Item $probe -Force -ErrorAction SilentlyContinue; Log "DONE"; exit 9 }
$base = Get-Content $env:READBACK_OUT -Raw -Encoding UTF8 | ConvertFrom-Json
$parent = $base.categories | Where-Object { $_.name -eq "Workwear" } | Select-Object -First 1
$child = $base.categories | Where-Object { $_.name -eq "Jackets" } | Select-Object -First 1
Log ("S0 totals products=" + $base.totals.products + " variants=" + $base.totals.variants)
Log ("S0 parent=" + $parent.id + " child=" + $child.id + " childParent=" + $child.parent_category_id)
if (-not $parent -or -not $child -or $child.parent_category_id -ne $parent.id) { Log "ABORT no two-level category"; Remove-Item $probe -Force; Log "DONE"; exit 9 }

Log "== build own fixtures =="
cmd /c "node `"$outDir\01-build-own-xlsx.cjs`" $($parent.id) $($child.id) > `"$outDir\s1-build.txt`" 2>&1"
Log ("build exit=" + $LASTEXITCODE)
Get-Content (Join-Path $outDir "s1-build.txt") -Encoding UTF8 | ForEach-Object { Log $_ }

$happyHandles = "maikede-b2xc-gallery-coat,maikede-b2xc-berth-shirt"

Log "== R1 import own .xlsx from scratch =="
$env:B2_CSV_FILE = Join-Path $outDir "fixtures\b2xc-own.xlsx"
$env:B2_CSV_EXPORT = Join-Path $outDir "r1-export.csv"
$env:B2_XLSX_DECODED = Join-Path $outDir "r1-decoded.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r1-import.log"
Log ("R1 exit=" + $code); ShowSummary "r1-import.log" "R1"
$env:READBACK_HANDLES = $happyHandles
$env:READBACK_OUT = Join-Path $outDir "r1-db.json"
Log ("R1 db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r1-db.log"))

Log "== R2 same .xlsx new process (expect 0 created) =="
$env:B2_CSV_EXPORT = Join-Path $outDir "r2-export.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r2-repeat.log"
Log ("R2 exit=" + $code); ShowSummary "r2-repeat.log" "R2"
$env:READBACK_OUT = Join-Path $outDir "r2-db.json"
Log ("R2 db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r2-db.log"))

Log "== R3 exported CSV fed back as input (expect 0 created) =="
$env:B2_CSV_FILE = Join-Path $outDir "r1-export.csv"
$env:B2_CSV_EXPORT = Join-Path $outDir "r3-export.csv"
$env:B2_XLSX_DECODED = ""
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r3-export-reimport.log"
Log ("R3 exit=" + $code); ShowSummary "r3-export-reimport.log" "R3"

Log "== R4 reordered-columns workbook with title row (expect created 2 / 4 SKU) =="
$env:B2_CSV_FILE = Join-Path $outDir "fixtures\b2xc-reordered.xlsx"
$env:B2_CSV_EXPORT = Join-Path $outDir "r4-export.csv"
$env:B2_XLSX_DECODED = Join-Path $outDir "r4-decoded.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r4-reordered.log"
Log ("R4 exit=" + $code); ShowSummary "r4-reordered.log" "R4"
$env:READBACK_HANDLES = "maikede-b2xc-dock-vest"
$env:READBACK_OUT = Join-Path $outDir "r4-db.json"
Log ("R4 db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r4-db.log"))

Log "== R5 plain CSV with CRLF + BOM (currency root-cause probe) =="
$lf = [System.IO.File]::ReadAllText((Join-Path $outDir "fixtures\b2xc-crlf-lf.csv"), [System.Text.Encoding]::UTF8)
$crlfText = [regex]::Replace($lf, "\r?\n", "`r`n")
$crlfFile = Join-Path $outDir "fixtures\b2xc-crlf.csv"
[System.IO.File]::WriteAllText($crlfFile, $crlfText, (New-Object System.Text.UTF8Encoding($true)))
$bytes = [System.IO.File]::ReadAllBytes($crlfFile)
$crlfCount = ([regex]::Matches($crlfText, "`r`n")).Count
Log ("R5 input bytes=" + $bytes.Length + " first4=" + (($bytes[0..3] | ForEach-Object { $_.ToString("x2") }) -join "") + " crlf_count=" + $crlfCount)
$env:B2_CSV_FILE = $crlfFile
$env:B2_CSV_EXPORT = Join-Path $outDir "r5-export.csv"
$env:B2_XLSX_DECODED = ""
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r5-crlf.log"
Log ("R5 exit=" + $code); ShowSummary "r5-crlf.log" "R5"
$env:READBACK_HANDLES = "maikede-b2xc-crlf-coat"
$env:READBACK_OUT = Join-Path $outDir "r5-db.json"
Log ("R5 db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r5-db.log"))

Log "== R6 workbook without Product Handle header (expect non-zero) =="
$env:B2_CSV_FILE = Join-Path $outDir "fixtures\b2xc-no-handle.xlsx"
$env:B2_CSV_EXPORT = Join-Path $outDir "r6-export.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r6-no-handle.log"
Log ("R6 exit=" + $code); ShowSummary "r6-no-handle.log" "R6"

Log "== R7a attribute template, shipped bytes as-is (handles renamed) =="
$tpl = Join-Path $root "docs\tasks\phase-b2\fixtures\b2-attribute-template.csv"
$tplBytes = [System.IO.File]::ReadAllBytes($tpl)
$tplRaw = [System.Text.Encoding]::UTF8.GetString($tplBytes)
Log ("R7a template bytes=" + $tplBytes.Length + " crlf=" + ([regex]::Matches($tplRaw, "`r`n")).Count + " lf=" + ([regex]::Matches($tplRaw, "`n")).Count)
$tplA = $tplRaw.Replace("{{category:Workwear}}", $parent.id).Replace("{{category:Jackets}}", $child.id).Replace("b2-template-example", "b2-template-recheck-a").Replace("TPL-SAMPLE-", "TPL-RCKA-")
$tplAFile = Join-Path $outDir "fixtures\b2-attribute-template-a.csv"
[System.IO.File]::WriteAllBytes($tplAFile, [System.Text.Encoding]::UTF8.GetBytes($tplA))
$env:READBACK_HANDLES = "b2-template-recheck-a"
$env:B2_CSV_FILE = $tplAFile
$env:B2_CSV_EXPORT = Join-Path $outDir "r7a-export.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r7a-template.log"
Log ("R7a exit=" + $code); ShowSummary "r7a-template.log" "R7a"
$env:READBACK_OUT = Join-Path $outDir "r7a-db.json"
Log ("R7a db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r7a-db.log"))

Log "== R7b same template normalised to LF (control) =="
$tplB = $tplRaw.Replace("{{category:Workwear}}", $parent.id).Replace("{{category:Jackets}}", $child.id).Replace("b2-template-example", "b2-template-recheck-b").Replace("TPL-SAMPLE-", "TPL-RCKB-")
$tplB = [regex]::Replace($tplB, "\r\n", "`n")
$tplBFile = Join-Path $outDir "fixtures\b2-attribute-template-b.csv"
[System.IO.File]::WriteAllText($tplBFile, $tplB, (New-Object System.Text.UTF8Encoding($true)))
$env:READBACK_HANDLES = "b2-template-recheck-b"
$env:B2_CSV_FILE = $tplBFile
$env:B2_CSV_EXPORT = Join-Path $outDir "r7b-export.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r7b-template-lf.log"
Log ("R7b exit=" + $code); ShowSummary "r7b-template-lf.log" "R7b"
$env:READBACK_OUT = Join-Path $outDir "r7b-db.json"
Log ("R7b db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "r7b-db.log"))

Log "== R8 multi-line cell inside a quoted field (documented limitation probe) =="
$env:B2_CSV_FILE = Join-Path $outDir "fixtures\b2xc-multiline.xlsx"
$env:B2_CSV_EXPORT = Join-Path $outDir "r8-export.csv"
$env:B2_XLSX_DECODED = Join-Path $outDir "r8-decoded.csv"
$code = RunMedusa "./src/scripts/b2-csv-import-export.ts" "r8-multiline.log"
Log ("R8 exit=" + $code); ShowSummary "r8-multiline.log" "R8"

Log "== final dump =="
$env:READBACK_HANDLES = $happyHandles + ",maikede-b2xc-dock-vest,maikede-b2xc-crlf-coat,b2-template-recheck-a,b2-template-recheck-b,maikede-b2xc-lantern-pant"
$env:READBACK_OUT = Join-Path $outDir "final-db.json"
Log ("final db exit=" + (RunMedusa "./src/scripts/b2x-recheck-dump.ts" "final-db.log"))

Log "== cleanup temp backend script =="
Remove-Item $probe -Force -ErrorAction SilentlyContinue
Log ("probe removed=" + (-not (Test-Path $probe)))
Log ("end " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Log "DONE"
