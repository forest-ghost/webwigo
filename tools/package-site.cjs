const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const { createHash } = require("node:crypto")
const os = require("node:os")
const path = require("node:path")

const root = path.resolve(__dirname, "..")
// Cloudflare Pages sets CF_PAGES=1 and publishes the dist directory.
const dist = process.argv.includes("--dist") || process.env.CF_PAGES === "1"
const output = dist ? path.join(root, "dist") : fs.mkdtempSync(path.join(os.tmpdir(), "webwigo-site-"))
const publicFiles = new Set([
  "index.html", "site.webmanifest", "LICENSE", "js/startup.js", "js/lib/lua-worker.js", "lib/leaflet.LICENSE", "lib/jszip.LICENSE",
  "lua/Wherigo.Engine.luac", "lua/WIGInternal.lua", "lua/dkjson-v2.5.lua",
  "lua/base64.lua", "lua/Loader.lua",
])
function addAssets(relativeDirectory) {
  const directory = path.join(root, relativeDirectory)
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith("."))
      continue
    const file = relativeDirectory + "/" + entry.name
    if (entry.isDirectory())
      addAssets(file)
    else if (entry.isFile() && /\.(?:css|js|html|png|gif|svg|woff2?|ttf|otf|eot|LICENSE)$/i.test(file))
      publicFiles.add(file)
  }
}

for (const directory of ["css", "img", "js", "lib"])
  addAssets(directory)

if (dist && fs.existsSync(output)) {
  const resolvedRoot = fs.realpathSync(root)
  const resolvedOutput = fs.realpathSync(output)
  if (path.relative(resolvedRoot, resolvedOutput) !== "dist" || fs.lstatSync(output).isSymbolicLink())
    throw new Error("Expected the build output directory inside the project")
  fs.rmSync(output, { recursive: true })
}
// A runtime-only update also changes the player asset version.
const hash = createHash("sha256").update(fs.readFileSync(path.join(root, "engine/files.json")))
for (const file of [...publicFiles].sort()) {
  const source = path.join(root, file)
  if (!fs.lstatSync(source).isFile())
    throw new Error("Expected a regular file: " + file)
  const target = path.join(output, file)
  fs.mkdirSync(path.dirname(target), { recursive: true })
  const bytes = fs.readFileSync(source)
  hash.update(file).update("\0").update(bytes).update("\0")
  fs.writeFileSync(target, bytes)
}

const version = hash.digest("hex").slice(0, 16)
const player = path.join(output, "index.html")
const html = fs.readFileSync(player, "utf8")
fs.writeFileSync(player, html
  .replace('name="webwigo-assets" content=""', 'name="webwigo-assets" content="' + version + '"')
  .replace(/((?:src|href)=")((?:js|lib|css)\/[^"]+)"/g, "$1$2?v=" + version + '"'))

// Cloudflare reads its response headers from _headers.
fs.writeFileSync(path.join(output, "_headers"), [
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin",
    "  Content-Security-Policy: base-uri 'self'; object-src 'none'; frame-ancestors 'self'",
    "/js/lib/lua-worker.js",
    "  Content-Security-Policy: default-src 'none'; script-src 'unsafe-eval'",
    "/js/*",
    "  Cache-Control: public, max-age=3600",
    "/lib/*",
    "  Cache-Control: public, max-age=3600",
    "/lua/*",
    "  Cache-Control: public, max-age=3600",
    "/css/*",
    "  Cache-Control: public, max-age=3600",
    "/img/*",
    "  Cache-Control: public, max-age=3600",
    "/",
    "  Cache-Control: no-cache",
    "",
  ].join("\n"))
const revision = "c2bc7eb39d38e0b164a11dcc748b8081db327770"
const archive = path.join(__dirname, "classic", revision + ".tar.gz")
const classic = path.join(output, "classic")
fs.mkdirSync(classic)
const playerFiles = ["index.html", "import.css", "manifest.cache", "LICENSE", "css", "img", "js", "lib", "lua"]
execFileSync("tar", [
  "-xzf", archive, "--strip-components", "1", "-C", classic,
  ...playerFiles.map(file => "webwigo-" + revision + "/" + file),
])
require("./include-engine.cjs")(output)
if (process.env.CF_PAGES === "1") require("./player-pair.cjs").publish(output)
console.log(output)
