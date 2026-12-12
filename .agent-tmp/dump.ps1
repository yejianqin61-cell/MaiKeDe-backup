param([string]$Out = "dump.txt")
$ErrorActionPreference = "Continue"
$root = "C:\Users\USER\Desktop\MaikeDe"
Set-Location $root
$log = Join-Path "$root\.agent-tmp" $Out
"" | Out-File -FilePath $log -Encoding utf8
$files = Get-Content (Join-Path "$root\.agent-tmp\filelist.txt")
foreach ($f in $files) {
  if ([string]::IsNullOrWhiteSpace($f)) { continue }
  $p = Join-Path $root $f
  "`n`n===== FILE: $f" | Out-File -FilePath $log -Append -Encoding utf8
  if (Test-Path $p) {
    try {
      $raw = [System.IO.File]::ReadAllBytes($p)
      if ($raw.Length -ge 2 -and $raw[0] -eq 0xFF -and $raw[1] -eq 0xFE) {
        $txt = [System.Text.Encoding]::Unicode.GetString($raw, 2, $raw.Length - 2)
      } elseif ($raw.Length -ge 3 -and $raw[0] -eq 0xEF -and $raw[1] -eq 0xBB -and $raw[2] -eq 0xBF) {
        $txt = [System.Text.Encoding]::UTF8.GetString($raw, 3, $raw.Length - 3)
      } else {
        $txt = [System.Text.Encoding]::UTF8.GetString($raw)
      }
      $txt | Out-File -FilePath $log -Append -Encoding utf8
    } catch { "ERROR reading: $_" | Out-File -FilePath $log -Append -Encoding utf8 }
  } else {
    "(missing)" | Out-File -FilePath $log -Append -Encoding utf8
  }
}
"`n===== END" | Out-File -FilePath $log -Append -Encoding utf8