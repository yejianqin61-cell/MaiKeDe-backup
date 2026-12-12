import assert from "node:assert/strict"
import { createRequire } from "node:module"
import test from "node:test"
import { checkBuildTypePolicy, findAddedComments } from "../../scripts/quality-policy-lib.mjs"

const require = createRequire(new URL("../../maikede-storefront/package.json", import.meta.url))
const typescript = require("typescript")
const filename = "fixture.tsx"
const singleLine = "/" + "/ inline note"
const openBlock = "/" + "*"
const closeBlock = "*" + "/"

test("inline, JSX and multiline comments on changed lines are reported", () => {
  const snippet = [
    `const inline = 4 ${singleLine}`,
    `const jsx = <div>{${openBlock} JSX note ${closeBlock}}</div>`,
    `${openBlock} first line`,
    "multi-line addition",
    closeBlock,
    "export { inline, jsx }",
  ].join("\n")

  assert.deepEqual(findAddedComments(typescript, filename, snippet, new Set([1, 2, 4, 6])).sort(), [
    `${filename}:1: new code comments are forbidden`,
    `${filename}:2: new code comments are forbidden`,
    `${filename}:4: new code comments are forbidden`,
  ])
})

test("unchanged comments and URLs or comment markers in literal text do not result in failures", () => {
  const snippet = [
    singleLine,
    'const url = "https://example.invalid/path"',
    "const jsx = <div>https://example.invalid/path</div>",
    `const marker = "${openBlock} not a comment ${closeBlock}"`,
  ].join("\n")

  assert.deepEqual(findAddedComments(typescript, filename, snippet, new Set([2, 3, 4])), [])
})

test("the Next.js policy rejects an enabled type bypass by plain, quoted or computed literal keys", () => {
  for (const name of ["ignoreBuildErrors", '"ignoreBuildErrors"', '["ignoreBuildErrors"]']) {
    const snippet = `module.exports = { typescript: { ${name}: true } }`
    assert.deepEqual(checkBuildTypePolicy(typescript, snippet, "next.config.js"), [
      "next.config.js: build must not bypass type errors",
    ])
  }
})

test("the Next.js policy accepts configs that leave build-time type checks enabled", () => {
  for (const config of ["{}", '{ typescript: { ["ignoreBuildErrors"]: false } }']) {
    assert.deepEqual(checkBuildTypePolicy(typescript, `module.exports = ${config}`, "next.config.js"), [])
  }
})
