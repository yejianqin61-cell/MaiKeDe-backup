const http = require("node:http")
const fs = require("node:fs")
const path = require("node:path")

const file = path.join(__dirname, "seed.json")
const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*")
  res.setHeader("Content-Type", "application/json")
  res.end(fs.readFileSync(file, "utf8"))
  console.log("SERVED", req.url)
})
server.listen(8099, "127.0.0.1", () => console.log("listening 8099"))
