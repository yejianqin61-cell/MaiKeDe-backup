import assert from "node:assert/strict"
import test from "node:test"
import { runStages } from "../../scripts/quality-runner.mjs"

function stage(name) {
  return { name, cwd: process.cwd(), args: [name], timeout: 1000 }
}

const outcome = (result) => ({
  name: result.name,
  status: result.status,
  exitCode: result.exitCode,
  signal: result.signal,
})

test("the quality gate passes when each stage exits with zero", () => {
  const times = [20, 35, 36, 44][Symbol.iterator]()
  const result = runStages([stage("types"), stage("unit")], {
    execute: (command, args, options) => {
      assert.equal(command, process.execPath)
      assert.ok(["types", "unit"].includes(args[0]))
      assert.equal(options.cwd, process.cwd())
      assert.equal(options.stdio, "inherit")
      assert.equal(options.timeout, 1000)
      return { status: 0, signal: null }
    },
    now: () => times.next().value,
  })

  assert.equal(result.passed, true)
  assert.deepEqual(result.results.map(outcome), [
    { name: "types", status: "passed", exitCode: 0, signal: null },
    { name: "unit", status: "passed", exitCode: 0, signal: null },
  ])
  assert.deepEqual(result.results.map(({ durationMs }) => durationMs), [15, 8])
})

test("a quality run with no stages does not count as verification", () => {
  assert.deepEqual(runStages([]), { passed: false, results: [] })
})

test("a nonzero exit fails the gate but a later stage still runs", () => {
  const executions = [
    { status: 2, signal: null },
    { status: 0, signal: null },
  ][Symbol.iterator]()
  const result = runStages([stage("types"), stage("unit")], {
    execute: () => executions.next().value,
  })

  assert.equal(result.passed, false)
  assert.deepEqual(result.results.map(outcome), [
    { name: "types", status: "failed", exitCode: 2, signal: null },
    { name: "unit", status: "passed", exitCode: 0, signal: null },
  ])
  assert.equal(executions.next().done, true)
})

test("a stage without an exit code or timed out result cannot pass", () => {
  const failedResults = [
    { status: null, signal: null },
    { status: null, signal: "SIGTERM" },
    { status: null, signal: "SIGTERM", error: Object.assign(new Error("stage timed out"), { code: "ETIMEDOUT" }) },
    { status: 0, signal: null, error: Object.assign(new Error("execution failed"), { code: "EIO" }) },
  ]
  for (const failedResult of failedResults) {
    const result = runStages([stage("types")], { execute: () => failedResult })
    assert.equal(result.passed, false)
    assert.deepEqual(result.results.map(outcome), [
      { name: "types", status: "failed", exitCode: failedResult.status, signal: failedResult.signal },
    ])
    if (failedResult.error) assert.equal(result.results[0].error, failedResult.error.code)
  }
})

test("a thrown execution error is reported and does not stop later stages", () => {
  let firstStage = true
  const result = runStages([stage("types"), stage("unit")], {
    execute: () => {
      if (firstStage) {
        firstStage = false
        throw Object.assign(new Error("execution unavailable"), { code: "EPERM" })
      }
      return { status: 0, signal: null }
    },
  })

  assert.equal(result.passed, false)
  assert.equal(result.results[0].error, "EPERM")
  assert.deepEqual(result.results.map(outcome), [
    { name: "types", status: "failed", exitCode: null, signal: null },
    { name: "unit", status: "passed", exitCode: 0, signal: null },
  ])
})
