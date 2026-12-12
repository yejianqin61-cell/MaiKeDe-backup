$ErrorActionPreference = 'Continue'
$base = 'C:\Users\USER\Desktop\MaikeDe'
$ev = "$base\docs\tasks\phase-b2\evidence\b2r4"
$out = "$base\mcp-results\r4-commit.txt"
Set-Location $base
'--- node --check ---' | Set-Content $out
node --check "$ev\check-r4-reviews.mjs" *>> $out
"check1=$LASTEXITCODE" | Add-Content $out
node --check "$ev\r4-reachable.mjs" *>> $out
"check2=$LASTEXITCODE" | Add-Content $out
# remove the crashed bootstrap experiment so the repo only carries what produced the evidence
if (Test-Path "$ev\r4-bootstrap-env.mjs") { Remove-Item "$ev\r4-bootstrap-env.mjs" -Force; 'removed r4-bootstrap-env.mjs (v3 experiment, never produced evidence)' | Add-Content $out }
'--- files to add ---' | Add-Content $out
Get-ChildItem $ev -File | Select-Object -ExpandProperty Name | Add-Content $out
git -C $base add -- "docs/tasks/phase-b2/r4-reviews-acceptance-plan.md" "docs/tasks/phase-b2/evidence/b2r4" *>> $out
"add-exit=$LASTEXITCODE" | Add-Content $out
'--- staged ---' | Add-Content $out
git -C $base diff --cached --name-only *>> $out
