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

const webSandbox="https://sandbox.webwigo.pages.dev/"
const endpoint="https://sandbox.wherigo-explorer.pages.dev/api/problem-report"
function reportURL(site){return site===webSandbox?endpoint:site+"api/problem-report"}
const cors={"Access-Control-Allow-Origin":new URL(webSandbox).origin,
  "Access-Control-Allow-Methods":"POST","Access-Control-Allow-Headers":"Content-Type"}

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
  assert.equal((await submit({...report,details:"Explorer local\nScreen: Map"},
    {host:"https://sandbox.wherigo-explorer.pages.dev",env:{}})).status,503)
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
    if(r.method()==="OPTIONS" && r.url()===endpoint)return route.fulfill({status:204,headers:cors})
    if (r.method()==="POST") {
      if(r.url()!==reportURL(site)) return route.abort()
      posted.push({headers:r.headers(),data:r.postDataJSON()})
      if(posted.length===1)return route.fulfill({status:503,body:""})
      // Exercise the real handler with an in-memory inbox. Lose the first
      // receipt and retry the same submission without storing a second copy.
      const request=new Request(reportURL(origin+"/"),{method:"POST",body:r.postData(),
        headers:{Origin:origin,"Content-Type":r.headers()["content-type"]}})
      const response=await onRequest({request,env:{REPORTS}})
      if(posted.length===2)return route.fulfill({status:200,body:"<html>fallback</html>"})
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),json:await response.json()})
    }
    return r.url().startsWith(site)||r.url().startsWith("blob:")?route.continue():route.abort()
  })
  // Opt out for the manual-only path, including when checking a live sandbox.
  await page.addInitScript(()=>localStorage.setItem("player.autoReports.v1","off"))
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
  const reportButton=page.locator("#id-load-err [data-report-problem]")
  await reportButton.waitFor()
  assert.ok(await reportButton.evaluate(button=>{
    const bounds=button.getBoundingClientRect()
    const panel=button.closest("#id-load-err").getBoundingClientRect()
    return bounds.left>=panel.left-1 && bounds.right<=panel.right+1 && bounds.height>=44
  }),"The report action fits inside the load error")
  await reportButton.tap()
  const dialog=page.locator("#problem-report"), preview=page.locator("#report-preview")
  await dialog.waitFor()
  assert.match(await preview.innerText(),explorer?/Record #1 starts outside the file/:/valid GWC header/)
  assert.ok(await page.locator("#report-game").isHidden())
  assert.ok(await page.locator("#report-send").evaluate(el=>el.getBoundingClientRect().bottom<=innerHeight),
    "the Send button should fit below long diagnostics on a phone")
  await page.setViewportSize({width:320,height:480})
  await page.waitForFunction(()=>innerHeight===480)
  const fits=await dialog.evaluate(el=>{
    const body=el.querySelector(".report-body")
    const footer=el.querySelector(".report-actions")
    body.scrollTop=body.scrollHeight
    return body.clientHeight>0 && footer.getBoundingClientRect().bottom<=innerHeight+1 &&
      [...footer.querySelectorAll("button")].every(button=>{
        const rect=button.getBoundingClientRect()
        return rect.height>=44 && rect.left>=0 && rect.right<=innerWidth
      })
  })
  assert.ok(fits,"Long reports scroll without hiding either action on a short phone")
  await page.setViewportSize({width:393,height:696})
  assert.doesNotMatch(await preview.innerText(),/private-name|PrivateURL|Trail test/i)
  await page.locator("#report-close").tap()
  assert.ok(await page.locator("#id-load-err").isVisible(),"return to the same file error")
  await page.reload({waitUntil:"domcontentloaded"})
  await choose(good)
  await page.locator("#id-splashscreen-play").waitFor()
  await page.evaluate(()=>{
    document.documentElement.dataset.theme="dark"
    window.dispatchEvent(new ErrorEvent("error",{filename:location.origin+"/js/app/app1.js?secret",lineno:271,
      error:new Error("PrivateAnswer")}))
    window.dispatchEvent(new ErrorEvent("error",{filename:location.origin+"/js/lib/m_gui.js?secret",lineno:42,
      error:new TypeError("PrivateAnswer 48.12345 1.54321")}))
  })
  await page.locator("#id-builder-tools").tap()
  await page.locator("#id-report-problem").tap()
  await dialog.waitFor()
  const details=await preview.innerText()
  assert.match(details,/Screen: Poster/)
  assert.match(details,/TypeError.*m_gui.js:42/)
  if(!explorer)assert.match(details,/app1\.js:271/)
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

test("both production sites accept automatic reports only on their own origin",async t=>{
  const {onRequest}=await import("../functions/api/problem-report.js")
  const {db,REPORTS}=inbox(t)
  for (const [host,player] of [["wherigo-explorer","Explorer"],["webwigo","WebWigo"]]) {
    const site="https://"+host+".pages.dev"
    const row={id:crypto.randomUUID(),category:"runtime",details:player+" build\nScreen: Message",note:"",cartridge:""}
    const post=(body,origin=site,destination=site)=>onRequest({env:{REPORTS},request:new Request(destination+"/api/problem-report",{
      method:"POST",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(body)
    })})
    const preview="https://other."+host+".pages.dev"
    assert.equal((await post(row,preview,preview)).status,403)
    assert.equal((await post(row,site+":8443",site+":8443")).status,403)
    assert.equal((await post(row,"https://sandbox."+host+".pages.dev")).status,403)
    for (const extra of [{category:"custom"},{note:"manual"},{cartridge:"secret"},{stack:"test"}])
      assert.equal((await post({...row,...extra})).status,400)
    for (const status of [201,200]) {
      const result=await post(row)
      assert.equal(result.status,status)
      assert.equal(result.headers.get("Access-Control-Allow-Origin"),null)
      assert.deepEqual(await result.json(),{received:row.id})
    }
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM reports WHERE category='runtime'").get().n,2)
})

test("only the WebWigo sandbox relays reports and it forwards no credentials",async t=>{
  const {onRequest}=await import("../functions/api/problem-report.js")
  const {db,REPORTS}=inbox(t)
  const host="https://sandbox.webwigo.pages.dev"
  const target="https://sandbox.wherigo-explorer.pages.dev/api/problem-report"
  const body={id:crypto.randomUUID(),note:"",cartridge:"",details:"WebWigo build\nScreen: Load error",category:"load"}
  const submit=(row,site=host)=>onRequest({request:new Request(site+"/api/problem-report",{
    method:"POST",headers:{Origin:site,"Content-Type":"application/json",Cookie:"private=1",Authorization:"private"},
    body:JSON.stringify(row)
  }),env:{}})
  const relay=t.mock.method(global,"fetch",async(url,options)=>{
    const request=new Request(url,options)
    assert.equal(url,target)
    assert.equal(request.headers.get("Origin"),host)
    assert.equal(request.headers.get("Cookie"),null)
    assert.equal(request.headers.get("Authorization"),null)
    return onRequest({request,env:{REPORTS}})
  })
  assert.equal((await submit(body,"https://webwigo.pages.dev")).status,503,"production needs its own binding")
  for(const extra of [{category:"custom"},{note:"manual"},{cartridge:"secret"},{stack:"test"}])
    assert.equal((await submit({...body,...extra})).status,400)
  assert.equal(relay.mock.calls.length,0)
  assert.equal((await submit(body)).status,201)
  assert.equal((await submit(body)).status,200)
  const rows=db.prepare("SELECT player,category FROM reports").all()
  assert.deepEqual(rows.map(r=>({...r})),[{player:"WebWigo",category:"load"}])
})

test("only the named WebWigo sandbox can receive cross-origin write receipts",async t=>{
  const {onRequest}=await import("../functions/api/problem-report.js")
  const {db,REPORTS}=inbox(t)
  const origin=new URL(webSandbox).origin
  const preflight=(source=origin,method="POST",header="content-type",url=endpoint)=>onRequest({
    request:new Request(url,{method:"OPTIONS",headers:{Origin:source,"Access-Control-Request-Method":method,
      "Access-Control-Request-Headers":header}}),env:{REPORTS}})
  const ok=await preflight()
  assert.equal(ok.status,204)
  assert.equal(ok.headers.get("Access-Control-Allow-Origin"),origin)
  assert.equal(ok.headers.get("Access-Control-Allow-Credentials"),null)
  for(const res of [await preflight("https://webwigo.pages.dev"),await preflight("null"),
    await preflight(origin,"GET"),await preflight(origin,"POST","authorization,content-type"),
    await preflight(origin,"POST","content-type",endpoint+"?extra")]){
    assert.ok(res.status>=400)
    assert.equal(res.headers.get("Access-Control-Allow-Origin"),null)
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM reports").get().n,0)
  const row={id:crypto.randomUUID(),category:"load",details:"WebWigo test\nScreen: Load",note:"",cartridge:""}
  const post=()=>onRequest({request:new Request(endpoint,{method:"POST",headers:{
    Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(row)}),env:{REPORTS}})
  for (const status of [201,200]){
    const receipt=await post()
    assert.equal(receipt.status,status)
    assert.equal(receipt.headers.get("Access-Control-Allow-Origin"),origin)
    assert.equal(receipt.headers.get("Access-Control-Allow-Credentials"),null)
    assert.deepEqual(await receipt.json(),{received:row.id})
  }
  assert.equal(db.prepare("SELECT COUNT(*) n FROM reports").get().n,1)
})

if(explorer)test("only enrolled callers see grouped report counts for their own inbox",async t=>{
  const {onRequest}=await import("../functions/api/report-alerts.js")
  function connect(host) {
    const {db,REPORTS}=inbox(t)
    db.exec(fs.readFileSync(path.join(__dirname,"alert-access.sql"),"utf8"))
    const original=REPORTS.prepare
    REPORTS.prepare=sql=>({bind:(...args)=>({...original(sql).bind(...args),
      all:()=>({success:true,results:db.prepare(sql).all(...args)})
    })})
    const token=require("node:crypto").randomBytes(32).toString("hex")
    const digest=(secret=token,after=0,site=host)=>onRequest({env:{REPORTS},
      request:new Request("https://"+site+"/api/report-alerts?after="+after,
        {headers:{Authorization:"Bearer "+secret}})})
    const enroll=()=>db.prepare("INSERT INTO alert_access(digest) VALUES(?)").run(
      require("node:crypto").createHash("sha256").update(token).digest("hex"))
    return {db,token,digest,enroll}
  }
  const sandbox=connect("sandbox.wherigo-explorer.pages.dev")
  const production=connect("wherigo-explorer.pages.dev")
  for(const client of [sandbox,production]){
    assert.equal((await client.digest()).status,403)
    client.enroll()
    assert.equal((await client.digest("0".repeat(64))).status,403)
    assert.equal((await client.digest(client.token,"-10")).status,400)
    for(const other of ["webwigo.pages.dev","other.wherigo-explorer.pages.dev"]){
      assert.equal((await client.digest(client.token,0,other)).status,404)
    }
  }
  assert.equal((await production.digest(sandbox.token)).status,403)
  assert.equal((await sandbox.digest(production.token)).status,403)
  sandbox.db.exec("INSERT INTO reports (id,player,note,cartridge,details,category) VALUES('a','Explorer','secret','title','private','load'),('b','Explorer','','','private','load'),('c','WebWigo','','','private','runtime')")
  production.db.exec("INSERT INTO reports (id,player,note,cartridge,details) VALUES('d','WebWigo','secret','title','private')")
  assert.deepEqual(await (await sandbox.digest()).json(),{next:3,counts:[
    {player:"Explorer",category:"load",total:2},{player:"WebWigo",category:"runtime",total:1}
  ]})
  assert.deepEqual(await (await production.digest()).json(),{next:1,counts:[{player:"WebWigo",category:"manual",total:1}]})
  assert.deepEqual(await (await sandbox.digest(sandbox.token,3)).json(),{next:3,counts:[]})
})

if(explorer)test("daily Gmail summary replaces only the old timer, retries and skips quiet days",()=>{
  const props=new Map([["key","existing"],["last","2"]]), sent=[], timers=[], schedule=[]
  let refused=true, down=false, quota=90, productionEnd=1, sandboxEnd=4
  const timer=name=>({getHandlerFunction:()=>name})
  const old=timer("sendAlerts"), unrelated=timer("unrelated")
  timers.push(old,unrelated)
  const chain={create(){timers.push(timer("sendAlerts"))}}
  for(const step of ["timeBased","atHour","nearMinute","inTimezone","everyDays"]){
    chain[step]=arg=>{schedule.push([step,arg]);return chain}
  }
  const env={
    Utilities:{getUuid:()=>require("node:crypto").randomUUID(),DigestAlgorithm:{SHA_256:"sha256"},
      computeDigest:(algorithm,text)=>Array.from(require("node:crypto").createHash(algorithm).update(text).digest())},
    ScriptApp:{getProjectTriggers:()=>timers.slice(),deleteTrigger:t=>timers.splice(timers.indexOf(t),1),
      newTrigger:name=>{assert.equal(name,"sendAlerts");return chain}},
    LockService:{getScriptLock:()=>({tryLock:()=>true,releaseLock:()=>{}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),
      setProperties:values=>Object.entries(values).forEach(([k,v])=>props.set(k,v))})},
    UrlFetchApp:{fetch:(url,opts)=>{
      const production=url.startsWith("https://wherigo-explorer.pages.dev/")
      const key=production?"productionKey":"key"
      const last=Number(props.get(production?"productionLast":"last")||0)
      assert.equal(opts.headers.Authorization,"Bearer "+props.get(key))
      assert.equal(opts.followRedirects,false)
      assert.equal(url,"https://"+(production?"":"sandbox.")+"wherigo-explorer.pages.dev/api/report-alerts?after="+last)
      const next=production?productionEnd:sandboxEnd
      const counts=last===next?[]:[{player:production?"WebWigo":"Explorer",category:production?"manual":"load",total:next-last}]
      return {getResponseCode:()=>production&&down?503:200,getContentText:()=>JSON.stringify({next,counts})}
    }},
    MailApp:{getRemainingDailyQuota:()=>quota,sendEmail:email=>{if(refused)throw Error("delivery failed");sent.push(email)}}
  }
  require("node:vm").runInNewContext(fs.readFileSync(path.join(__dirname,"sandbox-alerts.gs"),"utf8"),env)
  env.installAlerts()
  assert.deepEqual(schedule,[["timeBased",undefined],["inTimezone","America/Chicago"],["atHour",8],["nearMinute",0],["everyDays",1]])
  assert.equal(props.get("key"),"existing")
  const prodKey=props.get("productionKey")
  assert.match(prodKey,/^[a-f0-9]{64}$/)
  env.installAlerts()
  assert.equal(props.get("productionKey"),prodKey)
  assert.equal(timers.length,2)
  assert.ok(timers.includes(unrelated)&&!timers.includes(old))
  assert.throws(()=>env.sendAlerts(),/delivery failed/)
  assert.equal(props.get("last"),"2")
  assert.equal(props.has("productionLast"),false)
  refused=false
  quota=0
  env.sendAlerts()
  assert.equal(sent.length,0)
  quota=90
  env.sendAlerts();env.sendAlerts()
  assert.equal(sent.length,1)
  assert.equal(props.get("last"),"4")
  assert.equal(props.get("productionLast"),"1")
  assert.match(sent[0].subject,/3 new reports/)
  assert.match(sent[0].body,/Sandbox[\s\S]*Explorer \/ Cartridge load - 2/)
  assert.match(sent[0].body,/Production[\s\S]*WebWigo \/ Player feedback - 1/)
  assert.doesNotMatch(sent[0].body,/secret|title|private|existing|Bearer/)
  productionEnd=2
  down=true
  assert.throws(()=>env.sendAlerts(),/Production/)
  assert.equal(props.get("productionLast"),"1")
  sandboxEnd=5
  assert.throws(()=>env.sendAlerts(),/Production/)
  assert.equal(sent.length,2)
  assert.equal(props.get("last"),"5")
  assert.equal(props.get("productionLast"),"1")
  down=false
  env.sendTestSummary()
  assert.match(sent[2].subject,/test/i)
  assert.equal(props.get("productionLast"),"1","the test summary must leave unread reports alone")
  env.sendAlerts()
  assert.match(sent[3].subject,/1 new report$/)
  assert.doesNotMatch(sent[3].body,/Cartridge load/)
  env.sendAlerts()
  assert.equal(sent.length,4)
})

for(const deployment of ["sandbox","production"])
for(const engine of [webkit,chromium]) test(engine.name()+" "+deployment+" reports privately, retries offline and respects the switch",async t=>{
  const server=await serve(path.join(root,"dist"))
  t.after(()=>server.close())
  const browser=await engine.launch()
  t.after(()=>browser.close())
  const page=await browser.newPage({...devices["iPhone 13"],deviceScaleFactor:1,viewport:{width:393,height:696},
    reducedMotion:"reduce",serviceWorkers:"block"})
  const local="http://127.0.0.1:"+server.address().port+"/"
  const site="https://"+(deployment==="sandbox"?"sandbox.":"")+(explorer?"wherigo-explorer":"webwigo")+".pages.dev/"
  const received=[], errors=[]
  const key="player.autoReports.v1.pending"
  page.setDefaultTimeout(12000)
  page.on("pageerror",e=>errors.push(e.message))
  // Simulate a browser without service worker support during file tests.
  // Playwright's blocked registration otherwise looks like a failed install.
  if(explorer)await page.addInitScript(()=>{
    const broken=sessionStorage.getItem("brokenOffline")
    Object.defineProperty(navigator,"serviceWorker",{value:broken?{
      addEventListener(){}, register:async()=>{throw Error("PrivateURL")}
    }:undefined})
  })
  // Simulate each named origin. All submissions stay inside this test.
  await page.route("**/*",async route=>{
    const req=route.request()
    if(req.method()==="GET" && req.url().startsWith(site))
      return route.fulfill({response:await route.fetch({url:local+req.url().slice(site.length)})})
    if(req.url()!==reportURL(site))return route.abort()
    const headers=site===webSandbox?cors:{}
    if(req.method()==="OPTIONS")return route.fulfill({status:204,headers})
    if(req.method()!=="POST")return route.abort()
    const sent=await req.allHeaders()
    if(sent.cookie || sent.authorization || sent.origin!==new URL(site).origin)errors.push("unexpected credentials or origin")
    received.push(req.postDataJSON())
    if(received.length===1)return route.fulfill({status:503,headers,json:{}})
    return route.fulfill({status:201,headers,json:{received:received.at(-1).id}})
  })
  await page.context().addCookies([{name:"test",value:"private",url:reportURL(site)}])
  await page.goto(site+"?private=PrivateURL",{waitUntil:"domcontentloaded"})
  await page.locator("#id-start-choose").waitFor()
  await page.waitForFunction(()=>document.querySelector("#id-player-status").hidden)
  const drawer=explorer && deployment==="sandbox"
  const notice=page.locator("#auto-report-notice")
  async function checkNotice(state) {
    if(explorer){
      const footer=page.locator(".welcome-footer")
      assert.deepEqual(await footer.locator(":scope > *").evaluateAll(nodes=>nodes.map(n=>n.id||n.className)),
        ["id-offline-status","explorer-version"])
      assert.match(await footer.locator(".explorer-version").innerText(),/^(?:Sandbox )?v[\d.]+\+(?:local|[a-f0-9]{7})$/)
      await page.locator("#id-builder-tools").tap()
      const about=page.locator(drawer ? "#explorer-drawer [data-route=about]" : "#id-webwigo-about-link")
      if(!drawer && !await about.isVisible())await page.locator("summary:text-is('Settings')").tap()
      await about.tap()
      await page.locator("#id-webwigo-about.in #auto-report-notice").waitFor()
    }
    assert.ok(await notice.isVisible())
    assert.match(await notice.innerText(),state)
    if(explorer){
      await page.locator("#id-webwigo-about .close").tap()
      await page.locator("#id-webwigo-about").waitFor({state:"hidden"})
    }
  }
  await checkNotice(/are on/)
  assert.equal(received.length,0)
  const chooser=page.waitForEvent("filechooser")
  await page.locator("#id-start-choose").tap()
  const bad=cartridge(Buffer.from([1,2,3]))
  if(explorer)bad.writeUInt32LE(bad.length,11)
  else bad[0]=0
  await (await chooser).setFiles({name:"private-name.gwc",mimeType:"application/octet-stream",buffer:bad})
  await page.locator("#id-load-err").waitFor()
  await page.waitForRequest(req=>req.method()==="POST",{timeout:6000}).catch(()=>assert.ok(received.length))
  await page.waitForFunction(k=>!!localStorage.getItem(k),key)
  await page.reload({waitUntil:"domcontentloaded"})
  await page.waitForFunction(k=>!localStorage.getItem(k),key)
  assert.equal(received.length,2)
  assert.deepEqual(received[0],received[1])
  assert.equal(received[1].category,"load")
  assert.match(received[1].details,explorer?/Invalid GWC directory[\s\S]*record=1 start=\d+ fileSize=/:/ERR_BAD_SIGNATURE/)
  assert.equal(received[1].note+received[1].cartridge,"")
  await page.waitForFunction(()=>document.querySelector("#id-player-status").hidden)
  await page.context().setOffline(true)
  const fail=()=>page.evaluate(()=>{
    window.playerReport.failure("Cartridge runtime",new Error('private.lua:57: SecretAnswer 48.12345'))
  })
  await fail();await fail()
  await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k))?.length===1,key)
  assert.equal(received.length,2)
  await page.context().setOffline(false)
  await page.waitForFunction(k=>!localStorage.getItem(k),key)
  assert.equal(received.length,3)
  assert.match(received[2].details,/Lua line 57/)
  assert.doesNotMatch(JSON.stringify(received),/PrivateURL|private-name|Trail test|SecretAnswer|48\.12345|private\.lua/i)
  await fail()
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null)
  const toggle=page.locator("#id-auto-reports")
  const settings=drawer ? page.locator("#explorer-drawer [data-route=settings]") :
    page.locator("details").filter({has:toggle}).locator("summary")
  await page.locator("#id-builder-tools").tap()
  await settings.waitFor({state:"attached"})
  if(!await toggle.isVisible())await settings.tap()
  await page.evaluate(()=>window.playerReport.failure("Save progress",new Error("private")))
  assert.ok(await page.evaluate(k=>localStorage.getItem(k),key))
  await toggle.tap()
  assert.equal(await toggle.getAttribute("aria-pressed"),"false")
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null)
  await page.reload({waitUntil:"domcontentloaded"})
  await page.locator("#id-start-choose").waitFor()
  await page.waitForFunction(()=>document.querySelector("#id-player-status").hidden)
  await checkNotice(/are off/)
  await fail()
  assert.equal(await page.evaluate(k=>localStorage.getItem(k),key),null)
  assert.equal(received.length,3)
  if(explorer){
    await page.evaluate(()=>{
      localStorage.setItem("player.autoReports.v1","on")
      sessionStorage.setItem("brokenOffline","1")
    })
    const failedInstall=page.waitForRequest(r=>r.method()==="POST")
    await page.reload({waitUntil:"domcontentloaded"})
    await failedInstall
    await page.waitForFunction(k=>!localStorage.getItem(k),key)
    assert.equal(received.length,4)
    assert.equal(received[3].category,"offline")
    assert.doesNotMatch(received[3].details,/PrivateURL/)
  }
  await page.unrouteAll({behavior:"wait"})
  assert.deepEqual(errors,[])
})
