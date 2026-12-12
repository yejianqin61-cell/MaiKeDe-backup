$ErrorActionPreference = "Stop"
$root = "C:\Users\USER\Desktop\MaikeDe"

# My own scratch files from this round (not the other untracked dirs).
$mine = @("_beh.cmd","_beh.txt","_beh2.cmd","_beh2.txt","_done.txt","_gitst.cmd","_in.txt","_lint.txt","_live.txt","_liveprobe.cmd","_mig.cmd","_mig.txt","_np.cmd","_np.txt","_npout.txt","_out.txt","_pk.cmd","_pk.txt","_port.txt","_probe.cmd","_probeout.txt","_prod.cmd","_prod.json","_r4check.cmd","_r4check.txt","_serrtail.txt","_serve9100.cmd","_tail.ps1","_tsc.txt","_tsc_r4.txt","_unit.txt")
foreach ($f in $mine) {
  $p = Join-Path $root $f
  if (Test-Path $p) { Remove-Item $p -Force }
  $bp = Join-Path (Join-Path $root "maikede-backend\apps\backend") $f
  if (Test-Path $bp) { Remove-Item $bp -Force }
}

# The server log gets parked outside the repo (it is running from it).
$log = Join-Path $root "_server.log"
if (Test-Path $log) { Copy-Item $log "C:\Users\USER\AppData\Local\Temp\maikede-r4-server.log" -Force }
"cleanup-done"
