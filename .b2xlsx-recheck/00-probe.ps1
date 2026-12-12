$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$outDir = Join-Path $root ".b2xlsx-recheck"
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$out = Join-Path $outDir "00-repo-state.txt"
Set-Location $root

$lines = New-Object System.Collections.Generic.List[string]
$lines.Add("run_at: " + (Get-Date -Format "yyyy-MM-dd HH:mm:ss zzz"))
$lines.Add("== branch / HEAD ==")
$lines.Add((git rev-parse --abbrev-ref HEAD 2>&1 | Out-String).Trim())
$lines.Add((git log -1 --format="%H%n%ad%n%s" --date=iso 2>&1 | Out-String).Trim())
$lines.Add("== git status --porcelain (first 60) ==")
$lines.Add(((git status --porcelain=v1 2>&1) | Select-Object -First 60 | Out-String).Trim())
$lines.Add("== git log --oneline -6 ==")
$lines.Add((git log --oneline -6 2>&1 | Out-String).Trim())
$lines.Add("== git show --stat 775c759 ==")
$lines.Add((git show --stat --format="%H %ad %s" --date=iso 775c759 2>&1 | Out-String).Trim())
$lines.Add("== node / npm ==")
$lines.Add("node " + (node -v 2>&1 | Out-String).Trim())
$lines.Add("npm " + (npm -v 2>&1 | Out-String).Trim())
$lines.Add("== backend script files ==")
$lines.Add((Get-ChildItem -Path (Join-Path $root "maikede-backend\apps\backend\src\scripts") -Recurse -File | ForEach-Object { $_.FullName.Replace($root, "") + "  " + $_.Length + "  " + $_.LastWriteTime.ToString("yyyy-MM-dd HH:mm:ss") } | Out-String).Trim())
$lines.Add("== db env keys present (names only) ==")
$envFile = Join-Path $root "maikede-backend\apps\backend\.env"
if (Test-Path $envFile) {
  $lines.Add(((Get-Content $envFile -Encoding UTF8) | ForEach-Object { ($_ -split "=")[0] }) -join ", ")
} else { $lines.Add("no .env") }
$lines.Add("== EXITCODE=0 ==")
Set-Content -Path $out -Value ($lines -join "`r`n") -Encoding UTF8
