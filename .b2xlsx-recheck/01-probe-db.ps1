$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$outDir = Join-Path $root ".b2xlsx-recheck"
$out = Join-Path $outDir "01-categories.txt"
Set-Location $root
$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("run_at: " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
$lines.Add("== category rows ==")
$envVal = Select-String -Path (Join-Path $root "maikede-backend\apps\backend\.env") -Pattern "^DATABASE_URL=" | Select-Object -First 1
$dbUrl = ($envVal.Line -replace "^DATABASE_URL=", "").Trim().Trim('"')
$lines.Add("db host: " + (($dbUrl -replace ":[^:@/]+@", ":***@") ))
Push-Location (Join-Path $root "maikede-backend\apps\backend")
$psql = (Get-Command psql -ErrorAction SilentlyContinue)
if ($psql) {
  $lines.Add("psql: " + $psql.Source)
} else {
  $lines.Add("psql: not on PATH")
}
Pop-Location
$lines.Add("EXITCODE=0")
Set-Content -Path $out -Value ($lines -join "`r`n") -Encoding UTF8
