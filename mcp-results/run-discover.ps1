$ErrorActionPreference = 'Continue'
$env:R4_BASE = 'http://127.0.0.1:9610'
$env:R4_MODE = 'discover'
$env:R4_SPEC = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\r4-contract.json'
$env:R4_OUT = 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\run-discover.txt'
$out = 'C:\Users\USER\Desktop\MaikeDe\mcp-results\r4-discover-stdout.txt'
& node 'C:\Users\USER\Desktop\MaikeDe\docs\tasks\phase-b2\evidence\b2r4\check-r4-reviews.mjs' *> $out
"exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
