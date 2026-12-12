$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$ev = "$base\docs\tasks\phase-b2\evidence\b2r4"
$res = "$base\mcp-results"
$env:R4_BASE = 'http://127.0.0.1:9610'
$env:R4_SPEC = "$ev\r4-contract.json"
$env:R4_OUT = "$ev\r4-reachable-output.txt"
Set-Location $ev
$p = Start-Process -FilePath 'node' -ArgumentList @("$ev\r4-reachable.mjs") -NoNewWindow -Wait -PassThru -RedirectStandardOutput "$res\r4-reach.txt" -RedirectStandardError "$res\r4-reach-err.txt"
"exit=$($p.ExitCode)" | Add-Content "$res\r4-reach.txt"
# discover mode against the running build, writing the trace into the evidence dir
$env:R4_MODE = 'discover'
$env:R4_SPEC = "$ev\r4-contract.json"
$env:R4_OUT = "$ev\r4-discover-output.txt"
$p2 = Start-Process -FilePath 'node' -ArgumentList @("$ev\check-r4-reviews.mjs") -NoNewWindow -Wait -PassThru -RedirectStandardOutput "$res\r4-disc.txt" -RedirectStandardError "$res\r4-disc-err.txt"
"discover-exit=$($p2.ExitCode)" | Add-Content "$res\r4-reach.txt"
