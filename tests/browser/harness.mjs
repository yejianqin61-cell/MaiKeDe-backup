import assert from "node:assert/strict"
import { existsSync, mkdirSync, writeFileSync } from "node:fs"
import { createRequire } from "node:module"
import path from "node:path"
import { fileURLToPath } from "node:url"

export const LINUX_CHROMIUM_CANDIDATES = [
  "/snap/bin/chromium",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/usr/bin/google-chrome",
  "/opt/google/chrome/chrome",
]

export function resolveChromiumLaunchOptions({
  env = process.env,
  exists = existsSync,
  playwrightExecutablePath = "",
  candidates = LINUX_CHROMIUM_CANDIDATES,
} = {}) {
  const configured = env.MAIKEDE_BROWSER_BIN?.trim() || env.REFUND_BROWSER_BIN?.trim() || ""
  if (configured) {
    return { headless: true, executablePath: configured }
  }
  if (playwrightExecutablePath && exists(playwrightExecutablePath)) {
    return { headless: true }
  }
  for (const candidate of candidates) {
    if (exists(candidate)) {
      return { headless: true, executablePath: candidate }
    }
  }
  return { headless: true, channel: "chrome" }
}

export async function runIsolatedViteBrowser({
  name,
  mountPath,
  htmlTitle,
  rootElementId,
  entrySource,
  initialReport = {},
  viewport = { width: 1320, height: 850 },
  appSubdir = "maikede-backend/apps/backend",
  execute,
}) {
  assert.match(name, /^[A-Za-z0-9_-]+$/)
  assert.match(rootElementId, /^[A-Za-z0-9_-]+$/)
  assert.ok(typeof mountPath === "string" && mountPath.startsWith("/"))
  const root = fileURLToPath(new URL("../../", import.meta.url))
  const appRoot = path.join(root, appSubdir)
  const requireBackend = createRequire(path.join(root, "maikede-backend/apps/backend/package.json"))
  const requireBrowser = createRequire(new URL("../../maikede-e2e/package.json", import.meta.url))
  const { chromium } = requireBrowser("playwright")
  const { createServer } = requireBackend("vite")
  const entryPath = `/__${name}-entry.tsx`
  const entryFile = path.join(appRoot, entryPath.slice(1)).replaceAll("\\", "/")
  const html = `<html lang="en"><head><title>${htmlTitle}</title><meta name="viewport" content="width=device-width, initial-scale=1"></head><body><main id="${rootElementId}"></main><script type="module" src="${entryPath}"></script></body></html>`
  const report = { passed: false, checks: [], ...initialReport, backend: "isolated-fixture" }
  const output = path.join(root, ".quality")
  const server = await createServer({
    root: appRoot,
    configFile: false,
    envDir: false,
    cacheDir: path.join(output, `${name}-vite-cache`),
    appType: "custom",
    esbuild: { jsx: "automatic" },
    server: { host: "127.0.0.1", port: 0, open: false, hmr: false, fs: { allow: [root] } },
    plugins: [{
      name: `${name}-fixture`,
      resolveId(source) {
        if (source === entryPath) return entryFile
      },
      load(id) {
        if (id === entryFile) return entrySource
      },
      configureServer(vite) {
        vite.middlewares.use(async (req, res, next) => {
          const pathname = req.url ? req.url.split("?")[0] : ""
          if (pathname !== mountPath) return next()
          const pageHtml = await vite.transformIndexHtml(mountPath, html)
          res.setHeader("Content-Type", "text/html; charset=utf-8")
          res.end(pageHtml)
        })
      },
    }],
  })

  let browser
  try {
    await server.listen()
    const address = server.httpServer?.address()
    if (!address || typeof address === "string" || address.address !== "127.0.0.1") {
      throw new Error(`Browser fixture ${name} must bind to IPv4 loopback`)
    }
    const origin = `http://127.0.0.1:${address.port}`
    browser = await chromium.launch(
      resolveChromiumLaunchOptions({ playwrightExecutablePath: chromium.executablePath() })
    )
    const page = await browser.newPage({ viewport })
    page.setDefaultTimeout(12_000)
    const browserErrors = []
    page.on("pageerror", (error) => browserErrors.push(error.message))
    await execute({ page, origin, mountPath, report, output })
    assert.deepEqual(browserErrors, [])
    report.passed = true
  } catch (error) {
    report.error = error instanceof Error ? error.message : String(error)
    process.exitCode = 1
  } finally {
    await browser?.close().catch(() => undefined)
    await server.close().catch(() => undefined)
    mkdirSync(output, { recursive: true })
    writeFileSync(path.join(output, `${name}.json`), `${JSON.stringify(report, null, 2)}\n`)
    console.log(JSON.stringify(report, null, 2))
  }
  return report
}
