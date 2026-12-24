// Copy exactly one self-contained Engine build. A partial upgrade must fail packaging.
const fs=require("node:fs"),path=require("node:path"),{createHash}=require("node:crypto")
module.exports=function includeEngine(output){
 const source=path.join(__dirname,"../engine")
 const files=JSON.parse(fs.readFileSync(path.join(source,"files.json"),"utf8"))
 for(const required of ["index.html","_framework/dotnet.js","js/skins.js","js/foundation-worker.mjs"]){
  if(!Object.hasOwn(files,required))throw Error("Incomplete Engine build: "+required)
 }
 for(const [file,expected] of Object.entries(files)){
  if(!/^[\w./@ -]+$/.test(file)||file.startsWith("/")||file.includes("..")||file.includes("legacy-menu")||/\.(gwc|gwz|mp3)$/i.test(file))throw Error("Unsupported Engine asset "+file)
  const bytes=fs.readFileSync(path.join(source,file))
  if(createHash("sha256").update(bytes).digest("hex")!==expected)throw Error("Engine build mismatch: "+file)
  const target=path.join(output,"engine",file)
  fs.mkdirSync(path.dirname(target),{recursive:true})
  fs.writeFileSync(target,bytes)
 }
}
