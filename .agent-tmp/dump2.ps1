param([string]$Out = "dump2.txt")
$ProgressPreference = "SilentlyContinue"
$root = "C:\Users\USER\Desktop\MaikeDe"
$log = Join-Path "$root\.agent-tmp" $Out
$sb = New-Object System.Text.StringBuilder
function A([string]$s) { [void]$sb.AppendLine($s) }
try {
  Set-Location $root
  A "=== root=$root"
  $listPath = Join-Path "$root\.agent-tmp\filelist.txt"
  A "list exists: $(Test-Path $listPath)"
  $files = @(Get-Content -LiteralPath $listPath)
  A "count=$($files.Count)"
  foreach ($f in $files) {
    $t = $f.Trim()
    if ([string]::IsNullOrEmpty($t)) { continue }
    $p = Join-Path $root $t
    A ""
    A "===== FILE: $t"
    if (-not (Test-Path -LiteralPath $p)) { A "(missing)"; continue }
    $raw = [System.IO.File]::ReadAllBytes($p)
    if ($raw.Length -ge 2 -and $raw[0] -eq 0xFF -and $raw[1] -eq 0xFE) {
      $txt = [System.Text.Encoding]::Unicode.GetString($raw, 2, $raw.Length - 2)
    } elseif ($raw.Length -ge 3 -and $raw[0] -eq 0xEF -and $raw[1] -eq 0xBB -and $raw[2] -eq 0xBF) {
      $txt = [System.Text.Encoding]::UTF8.GetString($raw, 3, $raw.Length - 3)
    } else {
      $txt = [System.Text.Encoding]::UTF8.GetString($raw)
    }
    A $txt
  }
} catch {
  A ("EXCEPTION: " + $_.Exception.Message)
  A ($_.ScriptStackTrace)
}
[System.IO.File]::WriteAllText($log, $sb.ToString(), (New-Object System.Text.UTF8Encoding($false)))