$ErrorActionPreference = "Stop"
$file = "C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\src\scripts\b2-csv-import-export.ts"
$log  = "C:\Users\USER\Desktop\MaikeDe\.b2crlf-fix\01-patch.txt"
$lines = New-Object System.Collections.Generic.List[string]

$text = [System.IO.File]::ReadAllText($file)
$lines.Add("original bytes: " + (Get-Item $file).Length)

# 1) non-xlsx branch must normalize line endings
$oldReturn = @'
    if (!/\.xlsx$/i.test(file) && !zipContainer) {
      return { text: buffer.toString("utf8"), sheet: null, rows: 0, columns: [] }
    }
'@
$newReturn = @'
    if (!/\.xlsx$/i.test(file) && !zipContainer) {
      return {
        text: normalizeCsvLineEndings(buffer.toString("utf8")),
        sheet: null,
        rows: 0,
        columns: [],
      }
    }
'@
$count1 = ([regex]::Matches($text, [regex]::Escape($oldReturn))).Count
$lines.Add("return-block matches: $count1")
if ($count1 -ne 1) { throw "expected exactly one non-xlsx return block, found $count1" }
$text = $text.Replace($oldReturn, $newReturn)

# 2) document the normalisation in the header comment
$oldDoc = @'
 * Run from `maikede-backend/apps/backend`:
'@
$newDoc = @'
 * Line endings: the native `csv2json` splits on LF only, so a CRLF CSV used to
 * keep a trailing `\r` in the last cell of every line (the template's last
 * column is `Variant Price USD`, which silently stored `usd\r`). `readSource`
 * therefore normalizes CRLF/CR to LF for non-`.xlsx` input, while leaving
 * breaks inside quoted fields alone so multi-line descriptions keep their bytes.
 *
 * Run from `maikede-backend/apps/backend`:
'@
$count2 = ([regex]::Matches($text, [regex]::Escape($oldDoc))).Count
$lines.Add("doc-anchor matches: $count2")
if ($count2 -ne 1) { throw "expected exactly one doc anchor, found $count2" }
$text = $text.Replace($oldDoc, $newDoc)

# 3) helper next to the other module-level helpers
$oldHelper = @'
type CsvProduct = CreateProductWorkflowInputDTO & { handle: string }
'@
$newHelper = @'
type CsvProduct = CreateProductWorkflowInputDTO & { handle: string }

/**
 * Normalizes `\r\n` and lone `\r` to `\n` outside quoted fields.
 *
 * The native `csv2json` uses `\n` as its row separator and does not strip a
 * trailing `\r`, so a CRLF file (what Excel writes for "CSV UTF-8") ends up with
 * `\r` appended to the last cell of every row - i.e. `usd\r` as a price
 * currency. Breaks inside a quoted field are data, not row separators, so they
 * are copied through untouched.
 */
export const normalizeCsvLineEndings = (text: string): string => {
  let normalized = ""
  let quoted = false
  for (let index = 0; index < text.length; index++) {
    const char = text[index]
    if (char === '"') {
      // Inside a quoted field `""` is an escaped quote, not a toggle.
      if (quoted && text[index + 1] === '"') {
        normalized += '""'
        index++
        continue
      }
      quoted = !quoted
      normalized += char
      continue
    }
    if (char === "\r") {
      if (quoted) {
        normalized += char
      } else {
        normalized += "\n"
        if (text[index + 1] === "\n") {
          index++
        }
      }
      continue
    }
    normalized += char
  }
  return normalized
}
'@
$count3 = ([regex]::Matches($text, [regex]::Escape($oldHelper))).Count
$lines.Add("helper-anchor matches: $count3")
if ($count3 -ne 1) { throw "expected exactly one helper anchor, found $count3" }
$text = $text.Replace($oldHelper, $newHelper)

[System.IO.File]::WriteAllText($file, $text, [System.Text.UTF8Encoding]::new($false))
$lines.Add("patched bytes: " + (Get-Item $file).Length)
[System.IO.File]::WriteAllText($log, ($lines -join "`r`n"), [System.Text.UTF8Encoding]::new($false))
Write-Host "OK"
