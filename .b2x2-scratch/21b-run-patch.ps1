$ErrorActionPreference = 'Continue'
$log = 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\21-patch.log'
try {
  & 'C:\Users\USER\Desktop\MaikeDe\.b2x2-scratch\21-patch.ps1' *>&1 | Out-File -Encoding utf8 $log
  "exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $log
} catch {
  "ERROR: $($_.Exception.Message)" | Out-File -Append -Encoding utf8 $log
  "at: $($_.InvocationInfo.PositionMessage)" | Out-File -Append -Encoding utf8 $log
}
