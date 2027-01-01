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

// Bundle just the static AMD graph loaded after the chooser. Leave boot,
// optional tools, worker scripts and vendor shims on their original paths.
function startupBundle() {
  const visited = new Set(["app/app0"]) // Already running when it requests app1.
  const modules = []
  function include(id) {
    if (visited.has(id) || !/^(?:text!)?(?:app|lib)\//.test(id)) return
    visited.add(id)
    const template = id.startsWith("text!")
    const file = "js/" + (template ? id.slice(5) : id + ".js")
    if (!publicFiles.has(file)) throw new Error("Missing startup asset " + file)
    const source = fs.readFileSync(path.join(root, file), "utf8")
    const name = JSON.stringify(id)
    if (template) {
      modules.push("define(" + name + ", [], function() { return " + JSON.stringify(source) + " })")
      return
    }
    // First-party modules use a literal array of double-quoted dependencies.
    const match = /^define\((\[[^\]]*\]),/m.exec(source)
    if (!match) throw new Error("Expected a static AMD dependency list in " + file)
    JSON.parse(match[1].replace(/,\s*\]$/, "]")).forEach(include)
    // RequireJS assigns the entry point its name from the requested URL.
    modules.push(id === "app/app1" ? source : source.replace(/^define\(/m, "define(" + name + ", "))
  }
  include("app/app1")
  return modules.join("\n;\n")
}

// Preserve the cascade in document order. Vendor styles stay next to their
// images. Application URLs are relative to css/ in the packaged site.
const player = path.join(output, "index.html")
const styles = []
const html = fs.readFileSync(player, "utf8").replace(
  /<link rel="stylesheet" href="((?:css|js)\/[^"]+\.css)">/g, (_, file) => {
    if (!publicFiles.has(file)) throw new Error("Missing stylesheet " + file)
    const style = fs.readFileSync(path.join(root, file), "utf8")
    // look.js copies top-level compact rules to the desktop game column.
    // Keep the phone keyboard, map hiding and phone dark overrides out of
    // that column. layout.js still sees the nested rules on small screens.
    const phoneOverrides = file === "css/player-prompts.css" || file === "css/dark.css"
    styles.push(phoneOverrides ? "@media all {\n" + style + "\n}" : style)
    return styles.length === 1 ? '<link rel="stylesheet" href="css/player.css">' : ""
  })
const css = styles.join("\n")
const bundle = startupBundle()
const version = hash.update(html).update(css).update(bundle).digest("hex").slice(0, 16)
fs.writeFileSync(path.join(output, "js/app/app1.js"), bundle)
// Match the versioned font preload in the document.
fs.writeFileSync(path.join(output, "css/player.css"), css.replace(/\.woff2(?=")/g, ".woff2?v=" + version))
fs.writeFileSync(player, html
  .replace('id="webwigo-build">Local build', 'id="webwigo-build">Build ' + version.slice(0, 8))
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
require("./privacy.cjs").directory(output)
console.log(output)
