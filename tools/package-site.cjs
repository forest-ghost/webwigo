const { execFileSync } = require("node:child_process")
const fs = require("node:fs")
const { createHash } = require("node:crypto")
const os = require("node:os")
const path = require("node:path")

const root = path.resolve(__dirname, "..")
const vercel = process.argv.includes("--vercel")
const output = vercel ? path.join(root, "dist") : fs.mkdtempSync(path.join(os.tmpdir(), "webwigo-site-"))
const publicFiles = new Set([
  "index.html", "LICENSE", "js/startup.js", "js/lib/lua-worker.js", "lib/leaflet.LICENSE", "lib/jszip.LICENSE",
  "lua/Wherigo.Engine.luac", "lua/WIGInternal.lua", "lua/dkjson-v2.5.lua",
  "lua/base64.lua", "lua/Loader.lua",
])
const retiredLibraries = new Set([
  "lib/Bing.js", "lib/jquery-1.11.2.min.js", "lib/jquery-ui.min.js",
  "lib/js/bootstrap.js", "lib/js/bootstrap.min.js", "lib/js/npm.js",
])
function addAssets(relativeDirectory) {
  const directory = path.join(root, relativeDirectory)
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (entry.name.startsWith("."))
      continue
    const file = relativeDirectory + "/" + entry.name
    if (entry.isDirectory())
      addAssets(file)
    else if (entry.isFile() && /\.(?:css|js|html|png|gif|svg|woff2?|ttf|otf|eot|LICENSE)$/i.test(file)
             && !retiredLibraries.has(file))
      publicFiles.add(file)
  }
}

for (const directory of ["css", "img", "js", "lib"])
  addAssets(directory)

if (vercel && fs.existsSync(output)) {
  const resolvedRoot = fs.realpathSync(root)
  const resolvedOutput = fs.realpathSync(output)
  if (path.relative(resolvedRoot, resolvedOutput) !== "dist" || fs.lstatSync(output).isSymbolicLink())
    throw new Error("Expected the build output directory inside the project")
  fs.rmSync(output, { recursive: true })
}
const hash = createHash("sha256")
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

if (!vercel)
  fs.writeFileSync(path.join(output, "_headers"), [
    "/*",
    "  X-Content-Type-Options: nosniff",
    "  Referrer-Policy: strict-origin-when-cross-origin",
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
async function packageClassic() {
  const revision = "5188cf7cd476bec195a55b4ccbb55741f875198a"
  const archive = await fetch("https://codeload.github.com/forest-ghost/webwigo/tar.gz/" + revision, {
    signal: AbortSignal.timeout(30000),
  })
  if (!archive.ok)
    throw new Error("Could not fetch Classic WebWigo from GitHub (HTTP " + archive.status + ")")
  const classic = path.join(output, "classic")
  fs.mkdirSync(classic)
  const playerFiles = ["index.html", "import.css", "manifest.cache", "LICENSE", "css", "img", "js", "lib", "lua"]
  execFileSync("tar", [
    "-xzf", "-", "--strip-components", "1", "-C", classic,
    ...playerFiles.map(file => "webwigo-" + revision + "/" + file),
  ], { input: Buffer.from(await archive.arrayBuffer()) })

  const classicPlayer = path.join(classic, "index.html")
  const classicHtml = fs.readFileSync(classicPlayer, "utf8")
  const classicMenu = '<ul id="menu-right" class="menu">'
  if (!classicHtml.includes(classicMenu))
    throw new Error("Could not add the return link to the Classic WebWigo menu")
  fs.writeFileSync(classicPlayer, classicHtml
    .replace("</head>", `  <style>
      #webwigo-current-link { font-size: 14px; }
      @media (max-width: 700px) {
        #webwigo-current-link {
          position: fixed;
          bottom: calc(20px + env(safe-area-inset-bottom, 0px));
          left: 50%;
          transform: translateX(-50%);
          padding: 0 12px;
          border-radius: 4px;
          background: #0f59c1;
          color: white;
          line-height: 44px;
        }
      }
    </style>
  </head>`)
    .replace(classicMenu, classicMenu + '\n        <li><a id="webwigo-current-link" href="../">Back to Current WebWigo</a></li>'))
}

packageClassic().then(function() {
  console.log(output)
}).catch(function(error) {
  console.error(error.message)
  process.exitCode = 1
})
