$ErrorActionPreference = "Continue"
$outDir = "C:\Users\USER\Desktop\MaikeDe\.b2xlsx-recheck"
$log = Join-Path $outDir "03-check-log.txt"
Set-Content -Path $log -Value ("start " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz")) -Encoding UTF8
cmd /c "node `"$outDir\03-check-exports.cjs`" > `"$outDir\03-check-stdout.txt`" 2>&1"
Add-Content -Path $log -Value ("check exit=" + $LASTEXITCODE) -Encoding UTF8
Get-Content (Join-Path $outDir "03-check-stdout.txt") -Encoding UTF8 | Add-Content -Path $log -Encoding UTF8
Add-Content -Path $log -Value "DONE" -Encoding UTF8
