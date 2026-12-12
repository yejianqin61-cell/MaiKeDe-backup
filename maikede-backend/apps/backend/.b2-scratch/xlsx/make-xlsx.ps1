$ErrorActionPreference = 'Continue'
$dir = 'C:\Users\USER\Desktop\MaikeDe\maikede-backend\apps\backend\.b2-scratch\xlsx'
$log = Join-Path $dir 'make-xlsx.log'
Set-Content -Path $log -Value "=== make-xlsx $(Get-Date -Format o) ===" -Encoding utf8
function Log([string]$s) { $s | Out-File -FilePath $log -Append -Encoding utf8 }

$tsv = Join-Path $dir 'b2-excel-sample.tsv'
$xlsx = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\fixtures\b2-products-import.xlsx'

Log "--- build tsv"
$nodeOut = (& node (Join-Path $dir 'build-tsv.cjs') 2>&1)
Log ("node exit=" + $LASTEXITCODE)
Log ($nodeOut -join "`n")

$lines = @(Get-Content -Path $tsv -Encoding UTF8 | Where-Object { $_.Trim() -ne '' })
Log ("tsv lines=" + $lines.Count)
$rows = $lines | ForEach-Object { , ($_ -split "`t") }
Log ("row widths=" + (($rows | ForEach-Object { $_.Count }) -join ','))

$excel = $null
$wb = $null
try {
  $excel = New-Object -ComObject Excel.Application
  $excel.Visible = $false
  $excel.DisplayAlerts = $false
  $excel.ScreenUpdating = $false
  $wb = $excel.Workbooks.Add()
  $ws = $wb.Worksheets.Item(1)
  $ws.Name = 'Products'
  for ($r = 0; $r -lt $rows.Count; $r++) {
    $cells = $rows[$r]
    for ($c = 0; $c -lt $cells.Count; $c++) {
      $cell = $ws.Cells.Item($r + 1, $c + 1)
      $cell.NumberFormat = '@'
      $cell.Value2 = [string]$cells[$c]
    }
  }
  if (Test-Path $xlsx) { Remove-Item $xlsx -Force }
  New-Item -ItemType Directory -Force -Path (Split-Path $xlsx) | Out-Null
  $wb.SaveAs($xlsx, 51)
  Log "saved workbook"
} catch {
  Log ("ERROR " + $_.Exception.Message)
} finally {
  if ($wb -ne $null) { $wb.Close($false) }
  if ($excel -ne $null) { $excel.Quit() }
  if ($excel -ne $null) { [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }
}

Log ("xlsx exists=" + (Test-Path $xlsx))
if (Test-Path $xlsx) {
  $item = Get-Item $xlsx
  Log ("xlsx size=" + $item.Length)
  $bytes = [System.IO.File]::ReadAllBytes($xlsx)
  Log ("first bytes=" + (($bytes[0..3] | ForEach-Object { $_.ToString('x2') }) -join ' '))
}
Log "=== END make-xlsx ==="
