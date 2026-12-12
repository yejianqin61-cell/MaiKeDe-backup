#!/usr/bin/env node
/**
 * Cross-platform launcher for the jest suites.
 *
 * The original npm scripts used POSIX inline env prefixes
 * (`TEST_TYPE=unit NODE_OPTIONS=... jest ...`), which cmd.exe on Windows
 * cannot execute, so `npm run test:unit` / `npm run test:integration:http`
 * failed on this machine. This launcher sets the same environment variables
 * and runs the same jest CLI parameters on every platform.
 *
 * Usage: node scripts/run-jest-tests.js unit|integration:http|integration:modules
 */
const { spawnSync } = require("child_process")
const path = require("path")

const type = process.argv[2]
const allowed = ["unit", "integration:http", "integration:modules"]
if (!allowed.includes(type)) {
  console.error(`Unknown suite "${type}". Expected one of: ${allowed.join(", ")}`)
  process.exit(2)
}

let jestBin
try {
  jestBin = require.resolve("jest/bin/jest")
} catch {
  jestBin = path.join(path.dirname(require.resolve("jest/package.json")), "bin", "jest.js")
}

const args = [
  jestBin,
  type === "unit" ? "--silent" : "--silent=false",
  "--runInBand",
  "--forceExit",
  ...process.argv.slice(3),
]

const result = spawnSync(process.execPath, args, {
  stdio: "inherit",
  env: { ...process.env, TEST_TYPE: type, NODE_OPTIONS: "--experimental-vm-modules" },
})

process.exit(result.status ?? 1)
