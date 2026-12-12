$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\29-patch-doc.log'
try {
  & 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\29-patch-doc.ps1' *>&1 | Out-File -Encoding utf8 $log
  "exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $log
} catch {
  "ERROR: $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $log
}
