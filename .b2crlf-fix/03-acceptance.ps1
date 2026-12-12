$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$work = Join-Path $root ".b2crlf-fix"
$backend = Join-Path $root "maikede-backend\apps\backend"
$ev = Join-Path $root "docs\tasks\phase-b2\evidence\b2crlf"
New-Item -ItemType Directory -Force -Path $ev | Out-Null
$log = Join-Path $ev "00-run-log.txt"
function Log($s) { Add-Content -Path $log -Value $s -Encoding UTF8 }
Set-Content -Path $log -Value ("start " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")) -Encoding UTF8
Set-Location $backend

# read-only dump script (test-side tool, copied in for the run and removed after)
Copy-Item -Path (Join-Path $root "docs\tasks\phase-b2\evidence\b2xc\tools\readback.ts") -Destination (Join-Path $backend "src\scripts\b2x-recheck-dump.ts") -Force

function ShowSummary($file, $tag) {
  if (-not (Test-Path $file)) { Log ("$tag log missing: $file"); return }
  Get-Content $file -Encoding UTF8 | Select-String -Pattern "B2_SUMMARY|B2 import:|Error|error:|AssertionError" | Select-Object -First 6 | ForEach-Object { Log ("  " + $_.Line) }
}
function RunScript($file, $logName) {
  $out = Join-Path $work $logName
  cmd /c "npm exec -- medusa exec `"$file`" > `"$out`" 2>&1"
  return $LASTEXITCODE
}

# --- S. baseline totals ---
$env:READBACK_HANDLES = ""
$env:READBACK_OUT = Join-Path $work "s-db.json"
$code = RunScript "./src/scripts/b2x-recheck-dump.ts" "s-db.log"
Log ("S baseline exit=" + $code)
if ($code -ne 0) { Log "ABORT baseline"; Log "DONE"; exit 9 }
$base = Get-Content $env:READBACK_OUT -Raw -Encoding UTF8 | ConvertFrom-Json
$parent = $base.categories | Where-Object { $_.name -eq "Workwear" } | Select-Object -First 1
$child = $base.categories | Where-Object { $_.name -eq "Jackets" } | Select-Object -First 1
Log ("S baseline products=" + $base.totals.products + " variants=" + $base.totals.variants)
Log ("S categories Workwear=" + $parent.id + " Jackets=" + $child.id + " childParent=" + $child.parent_category_id)
if (-not $parent -or -not $child -or $child.parent_category_id -ne $parent.id) { Log "ABORT categories"; Log "DONE"; exit 9 }

$tpl = Get-Content (Join-Path $root "docs\tasks\phase-b2\fixtures\b2-products-import.csv") -Raw -Encoding UTF8
Log ("template b2-products-import.csv chars=" + $tpl.Length)

function MakeFixture($variant, $eol) {
  $text = [regex]::Replace($tpl, "\r\n|\r|\n", "`n")
  $text = $text.Replace("maikede-b2-fixture-jacket", "maikede-b2crlf-$variant-jacket")
  $text = $text.Replace("maikede-b2-fixture-overshirt", "maikede-b2crlf-$variant-overshirt")
  $text = $text.Replace("MKD-B2-JKT-", ("MKD-B2CRLF-" + $variant.ToUpper() + "-JKT-"))
  $text = $text.Replace("MKD-B2-OVS-", ("MKD-B2CRLF-" + $variant.ToUpper() + "-OVS-"))
  $text = $text.Replace("{{category:Workwear}}", $parent.id).Replace("{{category:Jackets}}", $child.id)
  if ($eol -eq "crlf") { $text = $text.Replace("`n", "`r`n") } elseif ($eol -eq "cr") { $text = $text.Replace("`n", "`r") }
  $file = Join-Path $work ("fixtures\b2crlf-$variant.csv")
  New-Item -ItemType Directory -Force -Path (Split-Path $file) | Out-Null
  [System.IO.File]::WriteAllText($file, $text, [System.Text.UTF8Encoding]::new($false))
  $bytes = [System.IO.File]::ReadAllBytes($file)
  Log ("fixture b2crlf-$variant bytes=" + $bytes.Length + " crlf=" + ([regex]::Matches($text, "`r`n")).Count + " bare_lf=" + ([regex]::Matches($text, "(?<!`r)`n")).Count + " bare_cr=" + ([regex]::Matches($text, "`r(?!`n)")).Count)
  return $file
}
$crlfFile = MakeFixture "crlf" "crlf"
$crFile = MakeFixture "cr" "cr"
$lfFile = MakeFixture "lf" "lf"

function HandlesOf($variant) { return "maikede-b2crlf-$variant-jacket,maikede-b2crlf-$variant-overshirt" }

function RunImport($file, $tag) {
  $env:B2_CSV_FILE = $file
  $env:B2_CSV_EXPORT = Join-Path $work ($tag + "-export.csv")
  $env:B2_XLSX_DECODED = ""
  $code = RunScript "./src/scripts/b2-csv-import-export.ts" ($tag + ".log")
  Log ("$tag exit=" + $code)
  ShowSummary (Join-Path $work ($tag + ".log")) $tag
  return $code
}
function RunDump($handles, $tag) {
  $env:READBACK_HANDLES = $handles
  $env:READBACK_OUT = Join-Path $work ($tag + "-db.json")
  $code = RunScript "./src/scripts/b2x-recheck-dump.ts" ($tag + "-db.log")
  Log ("$tag db exit=" + $code)
  if ($code -eq 0) {
    $db = Get-Content $env:READBACK_OUT -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($p in $db.products) {
      foreach ($v in $p.variants) {
        foreach ($pr in $v.prices) {
          Log ("  DB " + $p.handle + " sku=" + $v.sku + " currency=" + $pr.currency_code + " hex=" + $pr.code_hex + " amount=" + $pr.amount)
        }
      }
      Log ("  DB " + $p.handle + " cats=" + $p.categories.Count + " (" + (($p.categories | ForEach-Object { $_.name }) -join ">") + ") metaKeys=" + (($p.metadata.PSObject.Properties.Name) -join "/") + " desc_zh=" + $p.metadata.description_zh + " title_zh=" + $p.metadata.title_zh)
    }
    Log ("  DB matched products=" + $db.products.Count + " totals products=" + $db.totals.products + " variants=" + $db.totals.variants)
  }
  return $code
}

Log "== A. plain CSV with CRLF (defect case), fresh handles =="
$env:READBACK_HANDLES = (HandlesOf "crlf")
$env:READBACK_OUT = Join-Path $work "pre-a-db.json"
$code = RunScript "./src/scripts/b2x-recheck-dump.ts" "pre-a-db.log"
$pre = Get-Content $env:READBACK_OUT -Raw -Encoding UTF8 | ConvertFrom-Json
Log ("A pre-existing rows for new handles=" + $pre.products.Count + " exit=" + $code + " totals=" + $pre.totals.products + "/" + $pre.totals.variants)
$code = RunImport $crlfFile "a-crlf"
Log ("A db exit=" + (RunDump (HandlesOf "crlf") "a-crlf"))
Log "== A2. same CRLF file again in a new process =="
$code = RunImport $crlfFile "a2-crlf-repeat"

Log "== B. plain CSV with lone CR =="
$code = RunImport $crFile "b-cr"
Log ("B db exit=" + (RunDump (HandlesOf "cr") "b-cr"))

Log "== C. plain CSV with LF (control) =="
$code = RunImport $lfFile "c-lf"
Log ("C db exit=" + (RunDump (HandlesOf "lf") "c-lf"))

Log "== D. .xlsx regression, fresh import =="
$env:B2_CSV_FILE = Join-Path $root "docs\tasks\phase-b2\evidence\b2xc\fixtures\b2xc-own.xlsx"
$env:B2_CSV_EXPORT = Join-Path $work "d-xlsx-export.csv"
$env:B2_XLSX_DECODED = Join-Path $work "d-xlsx-decoded.csv"
$code = RunScript "./src/scripts/b2-csv-import-export.ts" "d-xlsx.log"
Log ("D xlsx exit=" + $code); ShowSummary (Join-Path $work "d-xlsx.log") "D"
Log "== D2. same workbook in a new process (expect 0 created) =="
$env:B2_CSV_EXPORT = Join-Path $work "d2-xlsx-export.csv"
$env:B2_XLSX_DECODED = ""
$code = RunScript "./src/scripts/b2-csv-import-export.ts" "d2-xlsx-repeat.log"
Log ("D2 xlsx exit=" + $code); ShowSummary (Join-Path $work "d2-xlsx-repeat.log") "D2"

Log "== E. exported CSV from the CRLF run fed back in (expect 0 created) =="
$env:B2_CSV_FILE = Join-Path $work "a-crlf-export.csv"
$env:B2_CSV_EXPORT = Join-Path $work "e-export-reimport-export.csv"
$code = RunScript "./src/scripts/b2-csv-import-export.ts" "e-export-reimport.log"
Log ("E exit=" + $code); ShowSummary (Join-Path $work "e-export-reimport.log") "E"

Log "== F. final totals =="
$env:READBACK_HANDLES = ""
$env:READBACK_OUT = Join-Path $work "f-db.json"
$code = RunScript "./src/scripts/b2x-recheck-dump.ts" "f-db.log"
$final = Get-Content $env:READBACK_OUT -Raw -Encoding UTF8 | ConvertFrom-Json
Log ("F final products=" + $final.totals.products + " variants=" + $final.totals.variants + " exit=" + $code)

Remove-Item (Join-Path $backend "src\scripts\b2x-recheck-dump.ts") -Force -ErrorAction SilentlyContinue
Log ("probe removed=" + (-not (Test-Path (Join-Path $backend "src\scripts\b2x-recheck-dump.ts"))))
Log ("end " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
Log "DONE"
