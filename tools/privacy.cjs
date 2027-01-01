// Validate the exact bytes being released. Never print a matched value.
const fs = require("node:fs")
const path = require("node:path")
const {execFileSync} = require("node:child_process")
const root = path.join(__dirname, "..")

function check(name, bytes) {
  const reject = reason => { throw new Error("Privacy check failed: " + reason) }
  if (/(?:^|[\\/])(?:\.env(?:\..*)?|\.npmrc|\.netrc|id_rsa|id_ed25519|credentials\.json|.*(?:handoff.*\.txt|\.(?:pdb|pfx|p12|key|pem|jks|keystore|dmp)))$/i.test(name))
    reject("private file or debugging artifact")
  const text = name + "\n" + bytes.toString("latin1").replace(/\0/g, "")
  if (/(?:[a-z]:[\\/]+users[\\/]+|\/Users\/)[^\\/\s]+[\\/]/i.test(text))
    reject("local profile path")
  if (/\b(?:DESKTOP|LAPTOP)-[A-Z0-9]{6,}\b/.test(text) || /\b[A-Z][a-z]{2,}'s ask\b/.test(text))
    reject("personal or device reference")
  if (/(?:gh[pousr]_[a-zA-Z0-9]{35,}|github_pat_\w{40,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35}|-----BEGIN (?:RSA |OPENSSH |EC )?PRIVATE KEY-----)/.test(text))
    reject("possible credential")
  if (/\b(?:password|client_secret|api_key|auth_token)\b["']?\s*[:=]\s*["'][\w+/.=-]{16,}["']/i.test(text))
    reject("possible hardcoded secret")
  if (/https?:\/\/[\w.-]+\.vercel\.app\b/i.test(text)) reject("deployment URL")
}
function directory(dir) {
  for (const item of fs.readdirSync(dir, {withFileTypes:true})) {
    const file = path.join(dir, item.name)
    if (item.isDirectory()) directory(file)
    else if (item.isFile()) check(item.name, fs.readFileSync(file))
    else throw new Error("Unexpected link or special file in release")
  }
}
if (require.main === module) {
  const files = execFileSync("git", ["ls-files", "-z"], {cwd:root,encoding:"utf8"}).split("\0").filter(Boolean)
  if (!files.length) throw new Error("Expected tracked files")
  for (const file of files) check(file,fs.readFileSync(path.join(root,file)))
  console.log("Privacy checks passed for",files.length,"tracked files")
}
module.exports = {directory,check}
