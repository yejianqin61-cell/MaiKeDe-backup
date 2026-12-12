const res = await fetch("http://127.0.0.1:9100/auth/user/emailpass", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ email: "dev-admin@maikede.local", password: "MaikedeDev2026!" }),
})
const body = await res.json().catch(() => ({}))
console.log("dev-admin login HTTP", res.status, body.token ? "(token issued)" : "(no token)")
console.log("message:", body.message || body.code || "none")