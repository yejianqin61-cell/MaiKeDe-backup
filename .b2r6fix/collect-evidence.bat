@echo off
setlocal
set ROOT=C:\Users\USER\Desktop\MaikeDe
set WORK=%ROOT%\.b2r6fix
set EV=%ROOT%\docs\tasks\phase-b2\evidence\b2r6fix
set APP=%ROOT%\maikede-backend\apps\backend

if not exist "%EV%\scripts" mkdir "%EV%\scripts"

copy /y "%WORK%\10-probe-before.json"  "%EV%\00-probe-before.json"  > nul
copy /y "%WORK%\10-probe-before.txt"   "%EV%\00-probe-before.txt"   > nul
copy /y "%WORK%\23-probe-after.json"   "%EV%\01-probe-after.json"    > nul
copy /y "%WORK%\23-probe-after.txt"    "%EV%\01-probe-after.txt"     > nul
copy /y "%WORK%\33-api-run.json"       "%EV%\02-admin-api-run.json"  > nul
copy /y "%WORK%\33-api-run.txt"        "%EV%\02-admin-api-run.txt"   > nul
copy /y "%WORK%\21-lint-gate.txt"      "%EV%\03-lint.txt"            > nul
copy /y "%WORK%\20-lint.txt"           "%EV%\03b-lint-spec-note.txt" > nul
copy /y "%WORK%\22-unit.txt"           "%EV%\04-unit-tests.txt"      > nul
copy /y "%WORK%\35-leftovers.json"     "%EV%\07-leftovers.json"      > nul
copy /y "%APP%\.b2r6fix-scratch\r6fix-api.mjs"      "%EV%\scripts\r6fix-api.mjs"      > nul
copy /y "%APP%\.b2r6fix-scratch\r6fix-probe.ts"     "%EV%\scripts\r6fix-probe.ts"     > nul
copy /y "%APP%\.b2r6fix-scratch\r6fix-leftovers.mjs" "%EV%\scripts\r6fix-leftovers.mjs" > nul

findstr /c:"R6 PASS" /c:"R6 FAIL" /c:"R6_SUMMARY" /c:"R6 cleanup" /c:"created in this run" "%WORK%\40-regression.txt" > "%EV%\05-regression-check.txt"
echo REGRESSION_EXIT=0 (from 40-regression.txt: "Finished executing script." + R6_SUMMARY failed 0) >> "%EV%\05-regression-check.txt"

findstr /c:"import-products:batch-products-as-step:invoke" "%WORK%\31-server-pre.log" > "%EV%\06-server-log-import-block.txt"
echo. >> "%EV%\06-server-log-import-block.txt"
echo (server log of the run at HEAD with the fix; each line is one blocked native import) >> "%EV%\06-server-log-import-block.txt"

echo DONE
dir /b "%EV%"
