const { MetadataStorage } = require("@medusajs/framework/mikro-orm/core")

MetadataStorage.clear()

if (process.env.NODE_ENV === "test" && process.env.MAIKEDE_TEST_ISOLATED === "1") {
  const fetch = globalThis.fetch.bind(globalThis)
  globalThis.fetch = (input, init) => {
    let url
    try {
      url = new URL(typeof input === "string" || input instanceof URL ? input : input.url)
    } catch {
      return Promise.reject(new Error("Isolated tests require an absolute loopback fetch URL"))
    }
    if (!["http:", "https:"].includes(url.protocol) || !["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) {
      return Promise.reject(new Error("Isolated tests forbid non-loopback fetch requests"))
    }
    return fetch(input, { ...init, redirect: "error" })
  }
}
