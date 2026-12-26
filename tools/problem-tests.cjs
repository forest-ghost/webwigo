// Reports are intercepted in the browser, including when testing a deployed host.
// Run from either player root after packaging: node --test tools/problem-tests.cjs
const {test} = require("node:test")
const assert = require("node:assert/strict")
const fs = require("node:fs")
const path = require("node:path")
const {DatabaseSync} = require("node:sqlite")
const {serve,cartridge} = require("./player-tests.cjs")
const root = path.resolve(__dirname,"..")
const {webkit,chromium,devices} = require(require.resolve("playwright",{paths:[root,path.join(root,"tests")]}))
const explorer = fs.existsSync(path.join(root,"foundation-preview/site/index.html"))

function inbox(t) {
  const db = new DatabaseSync(":memory:")
  t.after(()=>db.close())
  db.exec(fs.readFileSync(path.join(__dirname,"problem-reports.sql"),"utf8"))
  const REPORTS = {prepare:sql=>({bind:(...args)=>({
    run:()=>({success:true,meta:db.prepare(sql).run(...args)}),
    first:()=>db.prepare(sql).get(...args)
  })})}
  return {db,REPORTS}
}

test("the private inbox accepts a bounded POST once and never serves reports", async t=>{
  const {onRequest} = await import("../functions/api/problem-report.js")
  const {db,REPORTS} = inbox(t)
  const base="https://sandbox.webwigo.pages.dev"
  const report={id:crypto.randomUUID(),note:"It's frozen",cartridge:"",details:"WebWigo local\nScreen: Poster"}
  const submit=(data=report,{host=base,origin=host,method="POST",type="application/json",env={REPORTS}}={})=>
    onRequest({env,request:new Request(host+"/api/problem-report",{
      method,headers:{Origin:origin,"Content-Type":type},body:method==="POST"?JSON.stringify(data):undefined
    })})
  assert.equal((await submit(report,{method:"GET"})).status,405)
  assert.equal((await submit(report,{origin:"https://wrong.example"})).status,403)
  assert.equal((await submit(report,{host:"https://unknown.webwigo.pages.dev"})).status,403)
  assert.equal((await submit(report,{type:"text/plain"})).status,415)
  for(const invalid of [{location:1},{stack:""},{note:"a".repeat(401)},{details:"".padEnd(9000,"x")},{id:"bad"}])
    assert.equal((await submit({...report,...invalid})).status,400)
  assert.equal((await submit(report,{env:{}})).status,503)
  assert.equal((await submit(report,{env:{REPORTS:{prepare:()=>{throw Error()}}}})).status,503)
  assert.equal(db.prepare("SELECT COUNT(*) n FROM reports").get().n,0)
  for(const status of [201,200]){
    const response=await submit()
    assert.equal(response.status,status)
    assert.deepEqual(await response.json(),{received:report.id})
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM reports").get().n,1)
  assert.equal((await submit({...report,note:"different"})).status,429)
  db.exec("WITH RECURSIVE n(x) AS (VALUES(1) UNION ALL SELECT x+1 FROM n WHERE x<119) INSERT INTO reports (id,player,cartridge,note,details) SELECT x,'WebWigo','','','' FROM n")
  assert.equal((await submit({...report,id:crypto.randomUUID()})).status,429)
  assert.equal((await submit({...report,id:crypto.randomUUID(),details:"Explorer local\nScreen: Question"},
    {host:"https://wherigo-explorer.pages.dev"})).status,201)
})

for(const engine of [webkit,chromium]) test(engine.name()+" private feedback from a failed file and the running player",async t=>{
  const url=process.env.REPORT_TEST_URL
  const server=url?null:await serve(path.join(root,"dist"))
  if(server)t.after(()=>server.close())
  const browser=await engine.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage({...devices["iPhone 13"],deviceScaleFactor:1,viewport:{width:393,height:696},
    reducedMotion:"reduce",serviceWorkers:"block",permissions:["geolocation"],
    geolocation:{latitude:48.12345,longitude:1.54321,accuracy:5}})
  page.setDefaultTimeout(12000)
  const posted=[], errors=[]
  const {onRequest}=await import("../functions/api/problem-report.js")
  const {db,REPORTS}=inbox(t)
  const origin="https://sandbox."+(explorer?"wherigo-explorer":"webwigo")+".pages.dev"
  page.on("pageerror",e=>errors.push(e.message))
  const site=url||"http://127.0.0.1:"+server.address().port+"/"
  await page.route("**/*",async route=>{
    const r=route.request()
    if (r.method()==="POST") {
      if(r.url()!==site+"api/problem-report") return route.abort()
      posted.push({headers:r.headers(),data:r.postDataJSON()})
      if(posted.length===1)return route.fulfill({status:503,body:""})
      // Exercise the real handler with an in-memory inbox. Lose the first
      // receipt and retry the same submission without storing a second copy.
      const request=new Request(origin+"/api/problem-report",{method:"POST",body:r.postData(),
        headers:{Origin:origin,"Content-Type":r.headers()["content-type"]}})
      const response=await onRequest({request,env:{REPORTS}})
      if(posted.length===2)return route.fulfill({status:200,body:"<html>fallback</html>"})
      return route.fulfill({status:response.status,json:await response.json()})
    }
    return r.url().startsWith(site)||r.url().startsWith("blob:")?route.continue():route.abort()
  })
  await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{
    writeText:async text=>{if(window.blockCopy)throw Error();window.copied=text}
  }}))
  await page.goto(site+"?test=PrivateURL",{waitUntil:"domcontentloaded"})
  const choose=async buffer=>{
    const picker=page.waitForEvent("filechooser")
    await page.locator("#id-start-choose").tap()
    await (await picker).setFiles({name:"private-name.gwc",mimeType:"application/octet-stream",buffer})
  }
  const jpeg=await page.evaluate(()=>document.createElement("canvas").toDataURL("image/jpeg").split(",")[1])
  const good=cartridge(Buffer.from(jpeg,"base64"))
  const bad=Buffer.from(good)
  if (explorer) bad.writeUInt32LE(bad.length,11)
  else bad[0]=0
  await choose(bad)
  await page.locator("#id-load-err [data-report-problem]").tap()
  const dialog=page.locator("#problem-report"), preview=page.locator("#report-preview")
  await dialog.waitFor()
  assert.match(await preview.innerText(),explorer?/Record #1 starts outside the file/:/valid GWC header/)
  assert.ok(await page.locator("#report-game").isHidden())
  assert.ok(await page.locator("#report-send").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),
    "the Send button should fit below long diagnostics on a phone")
  assert.doesNotMatch(await preview.innerText(),/private-name|PrivateURL|Trail test/i)
  await page.locator("#report-close").tap()
  assert.ok(await page.locator("#id-load-err").isVisible(),"return to the same file error")
  await page.reload({waitUntil:"domcontentloaded"})
  await choose(good)
  await page.locator("#id-splashscreen-play").waitFor()
  await page.evaluate(()=>{
    document.documentElement.dataset.theme="dark"
    window.dispatchEvent(new ErrorEvent("error",{filename:location.origin+"/js/lib/m_gui.js?secret",lineno:42,
      error:new TypeError("PrivateAnswer 48.12345 1.54321")}))
  })
  await page.locator("#id-builder-tools").tap()
  await page.locator("#id-report-problem").tap()
  await dialog.waitFor()
  const details=await preview.innerText()
  assert.match(details,/Screen: Poster/)
  assert.match(details,/TypeError.*m_gui.js:42/)
  assert.doesNotMatch(details,/PrivateAnswer|48\.12345|1\.54321|secret|PrivateURL|private-name|Trail test|valid GWC header|GWC directory/i)
  const input=page.locator("#report-notes")
  await input.fill("The screen froze.")
  await page.locator("#report-include").check()
  assert.match(await preview.innerText(),/Trail test/)
  await page.locator("#report-copy").tap()
  await page.waitForFunction(()=>window.copied)
  assert.match(await page.evaluate(()=>window.copied),/The screen froze\.[\s\S]*Trail test/)
  await page.locator("#report-include").uncheck()
  await page.context().setOffline(true)
  await page.locator("#report-send").tap()
  assert.match(await page.locator("#report-result").innerText(),/Offline/)
  await page.context().setOffline(false)
  assert.equal(posted.length,0)
  for(const msg of ["unconfirmed","unconfirmed","received"]){
    await page.locator("#report-send").tap()
    await page.waitForFunction(m=>document.querySelector("#report-result").textContent.includes(m),msg)
  }
  assert.equal(posted.length,3)
  const {id,...data}=posted[0].data
  assert.deepEqual(data,{note:"The screen froze.",cartridge:"",details})
  assert.deepEqual(db.prepare("SELECT id,note,cartridge,details FROM reports").all().map(row=>({...row})),[{id,...data}])
  assert.ok(posted.every(post=>post.data.id===id && post.headers.origin===new URL(site).origin))
  assert.ok(await page.locator("#report-send").isDisabled())
  await page.locator("#report-close").tap()
  assert.equal(await input.inputValue(),"")
  assert.ok(await page.locator("#id-splashscreen-play").isVisible())
  await page.locator("#id-splashscreen-play").tap()
  await page.locator("#id-messagebox-button-1").tap({timeout:35000})
  await page.locator("#id-getinput-choice-1").tap()
  const answer=page.locator("#id-getinput-value")
  await answer.fill("KeepThisPrivate")
  await page.locator("#id-builder-tools").tap()
  await page.locator("#id-report-problem").tap()
  await dialog.waitFor()
  assert.match(await preview.innerText(),/Screen: Question/)
  assert.doesNotMatch(await preview.innerText(),/KeepThisPrivate|Trail test|your team name/)
  await page.locator("#report-close").tap()
  assert.equal(await answer.inputValue(),"KeepThisPrivate")
  await page.locator("#id-getinput-submit").tap()
  await page.locator("#id-messagebox").getByText(/Hello KeepThisPrivate/).waitFor()
  assert.equal(posted.length,3)
  // A missing application module should invoke the real startup failure path.
  await page.route("**/js/app/app1.js*",route=>route.abort())
  await page.reload({waitUntil:"domcontentloaded"})
  await page.evaluate(()=>{window.blockCopy=true})
  await page.locator("#id-player-status [data-report-problem]").tap()
  assert.match(await preview.innerText(),/Player startup/)
  await page.locator("#report-copy").tap()
  await page.waitForFunction(()=>document.querySelector("#report-result").textContent.includes("Select and copy"))
  assert.deepEqual(errors,[])
})
