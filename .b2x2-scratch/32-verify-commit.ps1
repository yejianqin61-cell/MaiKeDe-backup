$ErrorActionPreference = 'Continue'
$repo = 'C:\Users\USER\Desktop\MaikeDe'
$out = "$repo\.b2x2-scratch\32-verify-commit.txt"
Set-Location $repo
"HEAD: $(git rev-parse --short HEAD)" | Out-File -Encoding utf8 $out
"## files in commit" | Out-File -Append -Encoding utf8 $out
& git show --stat --format='%h %an <%ae>%n%s' HEAD | Select-Object -First 25 | Out-File -Append -Encoding utf8 $out
"## secret scan (HEAD tree)" | Out-File -Append -Encoding utf8 $out
& git grep -n -I 'B2x2Recheck' HEAD | Out-File -Append -Encoding utf8 $out
"grep1 exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
& git grep -n -I 'E2eAdmin2026' HEAD | Out-File -Append -Encoding utf8 $out
"grep2 exit=$LASTEXITCODE" | Out-File -Append -Encoding utf8 $out
"## header lines of the committed api2 copy" | Out-File -Append -Encoding utf8 $out
& git show 'HEAD:docs/tasks/phase-b2/evidence/b2r6r/scripts/b2x2-api2.mjs' | Select-Object -First 12 | Out-File -Append -Encoding utf8 $out
"## behind/ahead" | Out-File -Append -Encoding utf8 $out
& git rev-list --left-right --count origin/main...HEAD | Out-File -Append -Encoding utf8 $out
