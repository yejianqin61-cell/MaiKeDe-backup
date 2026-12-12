$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$ev = "$base\docs\tasks\phase-b2\evidence\b2r4"
$out = "$base\mcp-results\r4-boot.txt"
$env:R4_BASE = 'http://127.0.0.1:9610'
$env:R4_ENV_OUT = "$ev\r4-env.json"
$p = Start-Process -FilePath 'node' -ArgumentList @("$ev\r4-bootstrap-env.mjs") -NoNewWindow -Wait -PassThru -RedirectStandardOutput $out -RedirectStandardError "$base\mcp-results\r4-boot-err.txt"
"exit=$($p.ExitCode)" | Add-Content $out
