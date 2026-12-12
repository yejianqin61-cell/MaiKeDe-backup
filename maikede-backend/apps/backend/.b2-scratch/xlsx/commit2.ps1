$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$app = Join-Path $repo 'maikede-backend\apps\backend'
$log = Join-Path $app '.b2-scratch\xlsx\commit2.log'
Set-Content -Path $log -Value "=== commit2 $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

Set-Location $repo
$o = (& git log -3 --format='%an <%ae> | %cn <%ce>' 2>&1); Log ($o -join "`n")
$name = (& git log -1 --format='%an' 2>&1 | Out-String).Trim()
$email = (& git log -1 --format='%ae' 2>&1 | Out-String).Trim()
Log ("reusing author: " + $name + " <" + $email + ">")

(& git config user.name $name 2>&1) | Out-Null
(& git config user.email $email 2>&1) | Out-Null
Log ("config name=" + ((& git config user.name) -join '') + " email=" + ((& git config user.email) -join ''))

# drop the superseded mojibake log from the index and the tree
$stale = 'docs/tasks/phase-b2/evidence/b2xl/07-db-readback-utf8.txt'
(& git rm --cached --quiet -- $stale 2>&1) | Out-Null
Remove-Item (Join-Path $repo $stale) -ErrorAction SilentlyContinue

$message = @'
feat(catalog): import B2 product workbooks from .xlsx

- add a dependency-free .xlsx reader (OpenXML zip via node:zlib) that turns the
  first worksheet with a Product Handle header into the native template CSV
- let the B2 import script accept .xlsx directly and derive its assertions from
  the input, so the fixture and the attribute template both run unchanged
- add the Excel-made bilingual sample workbook, the editable attribute template
  and the run record with dev-database evidence
- emit LF rows: CRLF input made the native parser store "usd\r" as price currency
'@

$o = (& git commit -m $message 2>&1); Log ("commit exit=" + $LASTEXITCODE); Log ($o -join "`n")
Log "--- result"
$o = (& git log -2 --oneline 2>&1); Log ($o -join "`n")
$o = (& git show --stat --format='%H%n%an <%ae>%n%s' HEAD 2>&1); Log ($o -join "`n")
$o = (& git status --porcelain 2>&1); Log "--- status after"; Log ($o -join "`n")
Log "=== END commit2 ==="
