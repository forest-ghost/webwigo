// Runs without npm during site packaging. Never fetch or publish another repository's source.
"use strict"
const fs = require("node:fs")
const path = require("node:path")
const {createHash} = require("node:crypto")
const {execFileSync} = require("node:child_process")
const {setTimeout: sleep} = require("node:timers/promises")

const names = ["webwigo", "explorer"]
const sandboxes = {
  webwigo: "https://sandbox.webwigo.pages.dev/",
  explorer: "https://sandbox.wherigo-explorer.pages.dev/"
}
const controls = ["functions/api/problem-report.js", "tools/problem-reports.sql", "tools/problem-tests.cjs",
  "tools/player-pair.cjs", "tools/player-tests.cjs", "tools/player-fixes.json",
  ".github/workflows/player-pair.yml", "docs/player-pair.md"]
const shared = [
  "css/problem-report.css", "js/problem-report.js",
  "css/player-prompts.css", "js/layout.js", "js/map-viewport.js", "js/player-ui.js",
  "js/app/cue.js", "js/app/L.CustomButton.js", "js/app/prefs.js",
  ...["fdl","field_view","fleet","heading","luachunk","scr","text","url"].map(n=>"js/lib/m_"+n+".js"),
  ...["dtl__i","inpbox","list_0","list_i","luamsg","main_i","msgbox"].map(n=>"js/lib/tpl/"+n+".html")
]
const lock = "tools/player-review.json"
const digest = value => createHash("sha256").update(value).digest("hex")
const read = file => fs.readFileSync(file, "utf8").replace(/\r\n/g, "\n")
const json = file => JSON.parse(read(file))
const hash = file => digest(read(file))
const diff = (a,b) => [...new Set([...Object.keys(a),...Object.keys(b)])].filter(k=>a[k]!==b[k])
function requireThat(ok, message) { if (!ok) throw Error(message) }

function project(dir) {
  const root = fs.realpathSync(dir)
  const explorer = fs.existsSync(path.join(root,"foundation-preview/site/index.html"))
  const site = explorer ? "foundation-preview/site/" : ""
  const name = explorer ? "explorer" : "webwigo"
  const local = f => path.join(root, f)
  const file = f => local(controls.includes(f) ? f : site+f)
  requireThat(fs.existsSync(local(explorer ? "build.cjs" : "tools/package-site.cjs")), "Expected a player checkout")
  return {name, root, site, file, local}
}
const here = project(path.resolve(__dirname,".."))
function pair(peer) {
  requireThat(peer,"Pass the path to the other player checkout")
  const players = [here,project(peer)]
  requireThat(players[0].name!==players[1].name, "Expected WebWigo and Explorer")
  return names.map(name=>players.find(p=>p.name===name))
}

function tracker(p) {
  const rows = json(p.local("tools/player-fixes.json"))
  const ids = new Set()
  requireThat(Array.isArray(rows) && rows.length, "Missing player review")
  for (const row of rows) {
    requireThat(/^[a-z0-9-]+$/.test(row.id || "") && !ids.has(row.id) && row.change && row.test, "Incomplete or duplicate player review")
    ids.add(row.id)
    for (const name of names) {
      requireThat(/^(fixed|covered|specific) - \S/.test(row[name]), row.id+" unresolved for "+name)
    }
  }
  return rows
}
function snapshot(p) {
  const inputs = p.site ? ["build.cjs",p.site+"sw.js",p.site+"offline-assets.json",
    "foundation-preview/runtime.cjs","foundation-preview/list-offline-assets.cjs",
    "foundation-preview/use-published-runtime.cjs","foundation-preview/use-shared-engine.cjs",
    p.site+"_framework/dotnet.js","tests/runtime-package.cjs","tests/runtime-compatibility.cjs",
    ...fs.readdirSync(p.local(p.site+"browse")).map(f=>p.site+"browse/"+f),
    "functions/api/browse.js","tests/browse.cjs",
    "functions/api/report-alerts.js","tools/alert-access.sql","tools/sandbox-alerts.gs"] :
    ["tools/package-site.cjs","tools/include-engine.cjs","engine/files.json"]
  for (const d of ["css","js"]) {
    const prefix = p.site+d+"/"
    for (const f of fs.readdirSync(p.local(prefix),{recursive:true})) {
      if (/\.(?:css|html|m?js)$/i.test(f)) inputs.push(prefix+f.replaceAll("\\","/"))
    }
  }
  inputs.push(p.site+"index.html",...controls)
  const files = Object.fromEntries(inputs.sort().map(f=>[f,hash(p.local(f))]))
  const common = Object.fromEntries([...shared,...controls].map(f=>[f,hash(p.file(f))]))
  return {files,common,revision:digest(JSON.stringify(files))}
}
function compare(players) {
  const states = players.map(snapshot)
  const changes = diff(states[0].common, states[1].common)
  requireThat(!changes.length, "Shared files differ. Review both versions before syncing\n"+changes.join("\n"))
  return states
}
function validate(p) {
  const record = json(p.local(lock))
  const state = snapshot(p)
  const changes = diff(record.files,state.files)
  requireThat(!changes.length,"Unreviewed player changes in "+p.name+". Check both players and record a fix.\n"+changes.join("\n"))
  const rows = tracker(p)
  requireThat(record.history===digest(JSON.stringify(rows)) && rows.at(-1).id===record.id &&
    state.revision===record.pair[p.name] && names.every(name=>/^[\da-f]{64}$/.test(record.pair[name])),
    "Player review does not match the tracker or player")
  return {player:p.name, pair:digest(JSON.stringify(record.pair)), review:record.id}
}
function sync(players) {
  // The public tree is canonical. Never copy private code or replace a local edit.
  const [source,target] = players
  const old = json(target.local(lock))
  const changes = []
  for (const f of [...shared,...controls]) {
    const from=source.file(f), to=target.file(f)
    const relative=path.relative(target.root,to).replaceAll("\\","/")
    const prior=old.files[relative]
    const dest=fs.existsSync(to) ? hash(to) : undefined
    if (dest===hash(from)) continue
    requireThat(dest===prior && !path.relative(target.root,fs.realpathSync(path.dirname(to))).startsWith("..") &&
      (!dest || fs.lstatSync(to).isFile()), "Local edit or redirected path in Explorer. Reconcile manually: "+relative)
    changes.push([from,to])
  }
  for (const [from,to] of changes) fs.copyFileSync(from,to)
  console.log("Updated",changes.length,"shared files. Review git diff in both projects.")
}
function review(players,id) {
  const states = compare(players)
  const rows = tracker(players[0])
  requireThat(id===rows.at(-1).id,"Supply the new fix ID at the end of tools/player-fixes.json")
  const versions = {}
  for (const [i,p] of players.entries()) {
    versions[p.name] = states[i].revision
    if (fs.existsSync(p.local(lock))) {
      const prior = json(p.local(lock))
      const end = rows.findIndex(row=>row.id===prior.id)
      requireThat(end>=0 && end<rows.length-1 && prior.history===digest(JSON.stringify(rows.slice(0,end+1))),
        "Append a new review. Preserve all earlier decisions.")
      console.log(p.name,diff(prior.files,states[i].files))
    }
  }
  // No approvals written until both packaged players have passed and inputs stayed unchanged.
  for (const p of players) {
    const options={cwd:p.root,stdio:"inherit",windowsHide:true}
    execFileSync(process.execPath,p.site?["build.cjs"]:["tools/package-site.cjs","--dist"],options)
    if (p.site) execFileSync(process.execPath,["--test","tests/runtime-package.cjs"],options)
    execFileSync(process.execPath,["tools/player-tests.cjs"],options)
    execFileSync(process.execPath,["--test","tools/problem-tests.cjs"],options)
  }
  const checked=compare(players)
  for (const [i,p] of players.entries()) {
    requireThat(checked[i].revision===versions[p.name],"Player changed during review. Run again.")
  }
  for (const [i,p] of players.entries()) {
    const record={id, history:digest(JSON.stringify(rows)), pair:versions, files:states[i].files}
    fs.writeFileSync(p.local(lock),JSON.stringify(record,null,2)+"\n")
  }
}
async function verify(attempts) {
  const expected = validate(here)
  for (let n=0;n<attempts;n++) {
    try {
      await Promise.all(names.map(async name=>{
        const url=sandboxes[name]+"player-pair.json?v="+expected.pair+"&t="+Date.now()
        const r=await fetch(url,{redirect:"error",cache:"no-store",signal:AbortSignal.timeout(12000)})
        requireThat(r.ok, name+" sandbox unavailable ("+r.status+")")
        const actual=await r.json()
        requireThat(actual.player===name && actual.pair===expected.pair && actual.review===expected.review,
          "Waiting for matching "+name+" sandbox")
      }))
      console.log("Both sandbox builds match",expected.review)
      return
    } catch (err) {
      if (n===attempts-1) throw err
      console.warn(err.message)
      await sleep(8000)
    }
  }
}
function publish(output) {
  const stamp=validate(here)
  if (process.env.CF_PAGES_BRANCH===(here.site?"main":"master")) {
    execFileSync(process.execPath,[__filename,"verify"],{stdio:["ignore","ignore","inherit"],windowsHide:true})
  }
  // Keep the game, offline assets and engine on the static serving path.
  fs.writeFileSync(path.join(output,"_routes.json"),JSON.stringify({
    version:1,include:here.site?["/api/problem-report","/api/report-alerts","/api/browse"]:["/api/problem-report"],exclude:[]
  })+"\n")
  fs.writeFileSync(path.join(output,"player-pair.json"),JSON.stringify(stamp)+"\n")
}
module.exports={publish}
if(require.main===module) {
  const [action,peer,id]=process.argv.slice(2)
  switch(action) {
    case "sync": sync(pair(peer)); break
    case "review": review(pair(peer),id); break
    case "compare": {
      const players=pair(peer)
      compare(players)
      const [a,b]=players.map(validate)
      requireThat(a.pair===b.pair,"The two player reviews differ")
      console.log("Both players reviewed",a.review,shared.length,"shared files")
      break
    }
    case "check": console.log(validate(here)); break
    case "verify": verify(peer==="--wait"?24:3).catch(err=>{console.error(err);process.exitCode=1}); break
    case "test-peer": execFileSync(process.execPath,[here.local("tools/player-tests.cjs"),sandboxes[here.site?"webwigo":"explorer"]],{stdio:"inherit"});break
    default: throw Error("Use check, compare, sync, review, verify or test-peer. See docs/player-pair.md.")
  }
}
