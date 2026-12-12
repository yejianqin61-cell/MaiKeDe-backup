import { spawnSync } from "node:child_process"

export function runStages(stages, { execute = spawnSync, now = Date.now } = {}) {
  const results = []
  for (const stage of stages) {
    const started = now()
    console.log(`\n[quality] ${stage.name}`)
    let result
    try {
      const child = execute(process.execPath, stage.args, {
        cwd: stage.cwd,
        stdio: "inherit",
        timeout: stage.timeout ?? 180000,
        windowsHide: true,
        env: { ...process.env, CI: "true", ...(stage.env ?? {}) },
      })
      result = {
        name: stage.name,
        status: child.status === 0 && !child.error && !child.signal ? "passed" : "failed",
        exitCode: child.status ?? null,
        signal: child.signal ?? null,
        ...(child.error ? { error: child.error.code ?? child.error.name ?? "SPAWN_ERROR" } : {}),
      }
    } catch (error) {
      result = {
        name: stage.name,
        status: "failed",
        exitCode: null,
        signal: null,
        error: error?.code ?? error?.name ?? "SPAWN_ERROR",
      }
    }
    results.push({ ...result, durationMs: Math.max(0, now() - started) })
  }
  return { passed: results.length > 0 && results.every((result) => result.status === "passed"), results }
}
