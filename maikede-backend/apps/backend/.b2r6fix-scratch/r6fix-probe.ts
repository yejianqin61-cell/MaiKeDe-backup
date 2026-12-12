/**
 * B2 / R-6 follow-up: read-only probe of the current pure gate function.
 * Proves the mixed-alternatives behaviour (one alternative requires a file, the
 * other does not) with no server and no writes. Run from apps/backend:
 *   node ../../node_modules/@medusajs/cli/cli.js exec ./.b2r6fix-scratch/r6fix-probe.ts
 * Writes its JSON report to B2R6FIX_PROBE_OUT when that variable is set.
 */
import fs from "node:fs"
import { evaluatePublication, type CategoryLike } from "../src/lib/certification-gate"

const mixed: CategoryLike = {
  id: "pcat_mixed",
  name: "Outerwear",
  parent_category_id: null,
  metadata: {
    required_certifications: [
      { type: "OEKO-TEX", require_file: true },
      { type: "CE", require_file: false },
    ],
  },
}
const strict: CategoryLike = {
  id: "pcat_strict",
  name: "Strict",
  parent_category_id: null,
  metadata: { required_certifications: [{ type: "OEKO-TEX", require_file: true }] },
}

const publish = (metadata: Record<string, unknown>, category: CategoryLike = mixed) =>
  evaluatePublication(
    {
      id: "prod_probe",
      handle: "probe",
      status: "published",
      categories: [{ id: category.id }],
      metadata,
    },
    [mixed, strict]
  )

const cases = [
  {
    label: "P-A CE + number, no file, mixed rule",
    expected: "allowed: the CE alternative does not require a file",
    gate: publish({ certification_type: "CE", certification_number: "CE-1" }),
  },
  {
    label: "P-B OEKO-TEX + number, no file, mixed rule",
    expected: "blocked on certification_file_url",
    gate: publish({ certification_type: "OEKO-TEX", certification_number: "OK-1" }),
  },
  {
    label: "P-C CE + number, no file, rule requires OEKO-TEX(file) only",
    expected: "blocked on certification_type",
    gate: publish({ certification_type: "CE", certification_number: "CE-2" }, strict),
  },
  {
    label: "P-D no type at all, mixed rule",
    expected: "blocked on certification_type; the file is not part of the report",
    gate: publish({ certification_number: "X-1" }),
  },
]

const rows = cases.map((item) => ({
  label: item.label,
  expected: item.expected,
  ok: item.gate.ok,
  missing_fields: item.gate.violations.map((violation) => violation.missing_fields),
  message: item.gate.message,
}))

const mismatched = rows.filter((row) => {
  if (row.label.startsWith("P-A")) return !row.ok
  if (row.label.startsWith("P-B")) {
    return row.ok || JSON.stringify(row.missing_fields) !== '[["certification_file_url"]]'
  }
  if (row.label.startsWith("P-C")) {
    return row.ok || JSON.stringify(row.missing_fields) !== '[["certification_type"]]'
  }
  return row.ok || JSON.stringify(row.missing_fields[0]) !== '["certification_type"]'
}).length

const summary = {
  ranAt: new Date().toISOString(),
  total: rows.length,
  mismatched,
  rows,
}

const text = JSON.stringify(summary, null, 2)
const out = process.env.B2R6FIX_PROBE_OUT
if (out) {
  fs.writeFileSync(out, text)
}
console.info("R6FIX_PROBE " + text)
