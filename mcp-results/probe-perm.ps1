$ErrorActionPreference = 'Continue'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-perm.txt'
try { "stamp $(Get-Date -Format o)" | Out-File -Encoding utf8 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-write-test.txt'; $lines = @('write-ok') } catch { $lines = @('write-fail ' + $_.Exception.Message) }
try { $x = Get-CimInstance Win32_Process -Filter "Name='node.exe'"; $lines += 'cim-ok count=' + $x.Count } catch { $lines += 'cim-fail ' + $_.Exception.Message }
$lines | Out-File -Encoding utf8 $out
