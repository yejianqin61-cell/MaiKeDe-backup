import assert from "node:assert/strict"
import path from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { resolveChromiumLaunchOptions, runIsolatedViteBrowser } from "../browser/harness.mjs"
import { discoverBrowserSuites } from "../browser/run-all.mjs"

test("browser launcher prioritizes explicit env overrides over bundled or system binaries", () => {
  const options = resolveChromiumLaunchOptions({
    env: { MAIKEDE_BROWSER_BIN: " /custom/chromium ", REFUND_BROWSER_BIN: "/legacy/chromium" },
    exists: () => true,
    playwrightExecutablePath: "/ms-playwright/chromium",
  })
  assert.deepEqual(options, { headless: true, executablePath: "/custom/chromium" })
})

test("browser launcher uses bundled Playwright Chromium when present", () => {
  const options = resolveChromiumLaunchOptions({
    env: {},
    exists: (target) => target === "/ms-playwright/chromium",
    playwrightExecutablePath: "/ms-playwright/chromium",
  })
  assert.deepEqual(options, { headless: true })
})

test("browser launcher discovers Ubuntu snap or system Chromium when Playwright cache is absent", () => {
  const options = resolveChromiumLaunchOptions({
    env: {},
    exists: (target) => target === "/snap/bin/chromium",
    playwrightExecutablePath: "/missing/playwright/chromium",
  })
  assert.deepEqual(options, { headless: true, executablePath: "/snap/bin/chromium" })
})

test("browser launcher falls back to Chrome channel only when no binary candidate exists", () => {
  const options = resolveChromiumLaunchOptions({
    env: {},
    exists: () => false,
    playwrightExecutablePath: "/missing/playwright/chromium",
  })
  assert.deepEqual(options, { headless: true, channel: "chrome" })
})

test("browser suite runner discovers refund-admin and any .browser.mjs suite", () => {
  const browserDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../browser")
  const suites = discoverBrowserSuites(browserDir)
  assert.ok(suites.includes("refund-admin.mjs"))
})

test("browser launcher falls back to REFUND_BROWSER_BIN when MAIKEDE_BROWSER_BIN is whitespace-only", () => {
  const options = resolveChromiumLaunchOptions({
    env: { MAIKEDE_BROWSER_BIN: "   ", REFUND_BROWSER_BIN: " /legacy/chromium " },
    exists: () => false,
    playwrightExecutablePath: "",
  })
  assert.deepEqual(options, { headless: true, executablePath: "/legacy/chromium" })
})

test("isolated Vite browser harness rejects path-traversal fixture names or invalid mount paths before launching servers", async () => {
  await assert.rejects(() =>
    runIsolatedViteBrowser({
      name: "../escape",
      mountPath: "/__test",
      htmlTitle: "Test",
      rootElementId: "root",
      entrySource: "",
      execute: async () => {},
    })
  )
  await assert.rejects(() =>
    runIsolatedViteBrowser({
      name: "valid-fixture",
      mountPath: "relative-path",
      htmlTitle: "Test",
      rootElementId: "root",
      entrySource: "",
      execute: async () => {},
    })
  )
})
