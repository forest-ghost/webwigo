const {test} = require("node:test")
const assert = require("node:assert/strict")
const {check} = require("./privacy.cjs")

test("private artifacts are rejected without echoing their contents", () => {
  for (const name of [".env.local","dir/DEBUG.PDB","notes-handoff.txt","test.pem"])
    assert.throws(() => check(name, Buffer.alloc(0)), /Privacy check failed/)
  for (const value of ["C:" + "\\Users\\" + "Sample\\file", "/Users" + "/sample/file",
    "https://demo" + ".vercel.app", "ghp_" + "x".repeat(36), "Sample" + "'s ask"]) {
    for (const encoding of ["utf8","utf16le"]) {
      assert.throws(() => check("runtime.wasm",Buffer.from(value,encoding)),
        error => error.message.startsWith("Privacy check failed") && !error.message.includes(value))
    }
  }
  check("example.js",Buffer.from("https://authoring.example.org"))
})
