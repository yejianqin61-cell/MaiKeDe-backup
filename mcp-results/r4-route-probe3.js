const base = "http://127.0.0.1:9610"
const routes = ["/store/inquiries", "/store/reset-password", "/store/internal/route-matrix-xyz", "/store/carts"]
const out = "C:/Users/USER/Desktop/MaikeDe/mcp-results/r4-route-probe3.txt"
const lines = []
const run = async () => {
  for (const r of routes) {
    const res = await fetch(base + r, { method: "OPTIONS" })
    lines.push(`${r} OPTIONS ${res.status} allow=${res.headers.get("allow") || ""}`)
  }
  // Registered-but-405 tells a real route apart from the 404 publishable-key fallback.
  const inc = await fetch(base + "/store/inquiries-matrix-xyz", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
  lines.push(`unregistered POST ${inc.status} ${(await inc.text()).slice(0, 120)}`)
}
run().then(() => require("node:fs").writeFileSync(out, lines.join("\n") + "\n"))
