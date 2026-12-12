import fs from "node:fs"

const envPath = "C:/Users/USER/Desktop/MaikeDe/maikede-storefront/.env.local"
const env = Object.fromEntries(
  fs.readFileSync(envPath, "utf8").split(/\r?\n/).filter((l) => l && !l.startsWith("#") && l.includes("=")).map((l) => {
    const i = l.indexOf("=")
    return [l.slice(0, i).trim(), l.slice(i + 1).trim()]
  })
)
const key = env.NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
const body = {
  product_id: "prod_01M8KSPGF34MG6F5T2CB18NH4X",
  customer_name: "R5UI Acceptance",
  email: "r5ui.accept@example.invalid",
  quantity: 12,
  requirements: "R5UI acceptance sample: 200 custom jackets, navy, logo embroidery.",
}
const res = await fetch("http://127.0.0.1:9100/store/inquiries", {
  method: "POST",
  headers: { "content-type": "application/json", "x-publishable-api-key": key },
  body: JSON.stringify(body),
})
const text = await res.text()
console.log("STATUS", res.status)
console.log(text)
try {
  const parsed = JSON.parse(text)
  if (parsed.access_key) {
    fs.writeFileSync("C:/Users/USER/Desktop/MaikeDe/.b2r5ui-accept/seed.json", JSON.stringify({ id: parsed.inquiry.id, access_key: parsed.access_key }))
    console.log("SAVED seed.json")
  }
} catch {}
