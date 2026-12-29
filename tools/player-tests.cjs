// End-to-end checks common to both players. Use only generated local media and test input.
const assert = require("node:assert/strict")
const fs = require("node:fs")
const http = require("node:http")
const path = require("node:path")
const {once} = require("node:events")
const root = path.resolve(__dirname, "..")
const {chromium, webkit, devices} = require(require.resolve("playwright", {paths:[root,path.join(root,"tests")]}))

function cartridge(picture) {
  const lua = Buffer.from(`
    require "Wherigo"
    local cart = Wherigo.ZCartridge()
    cart.Name = "Trail test"
    cart.Id = "07fc6439-b47e-4774-b6d7-bd00948e9072"
    local image = Wherigo.ZMedia(cart)
    local choice = Wherigo.ZInput(cart)
    choice.InputType = "MultipleChoice"
    choice.Text = "Which trail?"
    choice.Choices = {"River", "Hill"}
    choice.Media = image
    local name = Wherigo.ZInput(cart)
    name.InputType = "Text"
    name.Text = "Name your team for this adventure. Use your team name throughout the adventure."
    function cart:OnStart()
      for _,title in ipairs({"Trail map","Lantern"}) do
        local item = Wherigo.ZItem(cart)
        item.Name = title
        item.Visible = true
        item:MoveTo(Wherigo.Player)
      end
      Wherigo.MessageBox {Media=image, Text="Welcome to the trail.", Buttons={"Next"},
        Callback=function() Wherigo.GetInput(choice) end}
    end
    function choice:OnGetInput(value)
      if value == "River" then Wherigo.GetInput(name) end
    end
    function name:OnGetInput(value)
      Wherigo.MessageBox {Text=value and "Hello " .. value or "Cancelled", Buttons={"Yes","No"}}
    end
    return cart
  `)
  function number(n,size=4) {
    const b=Buffer.alloc(size)
    b.writeUIntLE(n,0,size)
    return b
  }
  const str=s=>Buffer.from(s+"\0")
  const header=Buffer.concat([Buffer.alloc(32),number(65535,2),number(65535,2),
    str("Adventure"),str("Test"),Buffer.alloc(8),...["Trail test","07fc6439-b47e-4774-b6d7-bd00948e9072",
    "Trail test","","1","Test","",""].map(str),number(0),str("")])
  const start=9+12+4+header.length
  // A valid media-first directory and a gap between records. Read by ID and offset.
  return Buffer.concat([Buffer.from([2,10,67,65,82,84,0]),number(2,2),number(1,2),number(start+4+lua.length+13),
    number(0,2),number(start),number(header.length),header,number(lua.length),lua,Buffer.alloc(13),
    Buffer.from([1]),number(1),number(picture.length),picture])
}

async function serve(dir) {
  const types={".html":"text/html",".js":"text/javascript",".mjs":"text/javascript",".css":"text/css",
    ".wasm":"application/wasm",".png":"image/png",".jpg":"image/jpeg",".webp":"image/webp",".svg":"image/svg+xml",
    ".json":"application/json",".woff2":"font/woff2",".woff":"font/woff"}
  const server=http.createServer((req,res)=>{
    const pathname=new URL(req.url,"http://localhost").pathname
    const file=path.resolve(dir,"."+(pathname==="/" ? "/index.html":pathname))
    if(!file.startsWith(dir+path.sep))return res.writeHead(404).end()
    fs.readFile(file,(err,data)=>{
      if(err)return res.writeHead(404).end()
      res.writeHead(200,{"Content-Type":types[path.extname(file)]||"application/octet-stream","Cache-Control":"no-store"})
      res.end(data)
    })
  })
  server.listen(0,"127.0.0.1")
  await once(server,"listening")
  return server
}

// Load the actual save module in a separate browser profile. Keep a GPS
// transaction busy until a real reload closes it. A command must not be
// recorded in the fallback or let later GPS points jump ahead of it.
async function checkReloadFixes(browser,url,explorer) {
  const page=await browser.newPage({serviceWorkers:"block"})
  try {
    const blank=new URL(explorer?"receipt-test":"engine/receipt-test",url).href
    await page.route(blank,route=>route.fulfill({contentType:"text/html",body:"<!doctype html><title>GPS test</title>"}))
    await page.goto(blank)
    await page.evaluate(async()=>{
      const saves=await import("./js/foundation-save.mjs")
      const journal=await saves.openInputJournal()
      const owner={id:"test",revision:"first",stream:journal.stream,through:0}
      await saves.writeSave(new Uint8Array([7]),"checkpoint","fixture.gwc",owner)
      const gps=n=>({action:"gps",location:[48,n,5,0]})
      await journal.append(gps(1))
      const original=IDBObjectStore.prototype.get
      IDBObjectStore.prototype.get=function(key){
        const req=original.apply(this,arguments)
        if(key?.[1]==="writer" && this.transaction.mode==="readwrite"){
          IDBObjectStore.prototype.get=original
          const hold=()=>{original.call(this,key).onsuccess=hold}
          hold()
          window.held=true
        }
        return req
      }
      journal.append(gps(2)).catch(()=>{})
      journal.append(gps(3)).catch(()=>{})
      journal.append({action:"barrier"}).catch(()=>{})
      journal.append(gps(4)).catch(()=>{})
    })
    await page.waitForFunction(()=>window.held)
    await page.reload()
    const result=await page.evaluate(async()=>{
      const saves=await import("./js/foundation-save.mjs")
      const available=await saves.hasSave()
      const first=await saves.readSave(),second=await saves.readSave()
      return [available,first.game,first.pending.map(r=>[r.number,r.step.location[1]]),second.pending.length]
    })
    assert.deepEqual(result,[true,"checkpoint",[[1,1],[2,2],[3,3]],3])
    console.log("Reload recovered GPS fixes once, in order, up to the first command")
  } finally {await page.close()}
}

async function checkNearbyOrder(page) {
  const refresh=entries=>page.evaluate(entries=>{
    const items=entries.map(([idx,name,description,fix],distance)=>({
      idx,name,description,commands:[],distance,clickable:false,...fix
    }))
    window.require("lib/m_wig").trigger("evt-wig-refresh-objects",{items,zones:[],tasks:[],inven:[]})
    return items.map(item=>item.idx)
  },entries)
  const a=[85,"Guide","Here"], b=[52,"Key","First"], c=[19,"Key","Second"]
  // A tab may have loaded the previous UI script just before a deploy.
  // With that API, opening the list must still work on its original terms.
  await refresh([a,b,c])
  await page.evaluate(()=>{
    window.testPlayerUI = window.WherigoPlayerUI
    const {nearbyRows, orderNearby, ...previous} = window.testPlayerUI
    window.WherigoPlayerUI = Object.freeze(previous)
  })
  await page.locator('.mobile-category-bar button[data-category="2"]').tap({timeout:5000})
  await page.locator('#id-listscreen[data-category="2"] .wig-list-item').first().waitFor({timeout:5000})
  await page.evaluate(()=>{
    window.WherigoPlayerUI = window.testPlayerUI
    delete window.testPlayerUI
  })
  await page.locator('.mobile-category-bar button[data-category="3"]').tap({timeout:5000})
  await page.locator('#id-listscreen[data-category="3"]').waitFor({timeout:5000})
  await refresh([a,b,c])
  await page.locator('.mobile-category-bar button[data-category="2"]').tap({timeout:5000})
  const list=page.locator('#id-listscreen[data-category="2"]')
  const rows=list.locator(".wig-list-item")
  const labels=()=>rows.evaluateAll(buttons=>buttons.map(button=>button.textContent.trim().replace(/\s+/g," ")))
  await rows.nth(1).waitFor({timeout:5000})
  assert.deepEqual(await labels(),["Guide Here","Key First","Key Second"])
  const at=(distance,lat=47,lng=1)=>({distance,location:{lat,lng},routable:true})
  // The engine keeps changing distance order, including between deliberately
  // separate points. Only the display should hold continuously visible rows.
  const east=[[...c,at(5,47,1.001)],[...b,at(55)],[...a,at(60,47.001)]]
  const west=[[...b,at(5)],[...c,at(55,47,1.001)],[...a,at(57,47.001)]]
  const button=await rows.nth(1).elementHandle()
  await button.focus()
  for(const fix of [east,west,east,west]){
    assert.deepEqual(await refresh(fix),fix.map(row=>row[0]),"leave real distance changes in the engine catalog")
    assert.deepEqual(await labels(),["Guide Here","Key First","Key Second"],"hold visible rows while crossing the midpoint")
    assert.ok(await button.evaluate(b=>b.isConnected && b===document.activeElement),"hold the focused button")
  }
  assert.equal(await page.locator('.place-object, .leaflet-marker-icon[title="Guide"], .leaflet-marker-icon[title="Key"]').count(),0,"no item or character markers")
  // With no survivors, re-entry on either side starts in the current engine order.
  await refresh([])
  await refresh(east)
  assert.deepEqual(await labels(),["Key Second","Key First","Guide Here"],"enter from the east")
  await refresh([])
  await refresh(west)
  assert.deepEqual(await labels(),["Key First","Key Second","Guide Here"],"enter from the west")
  await refresh([])
  // Distinct points at essentially equal distances still follow the engine.
  await refresh([[...a,at(6)],[...b,at(6+1e-9,47,1.001)],[...c,at(6+2e-9,47.001)]])
  assert.deepEqual(await labels(),["Guide Here","Key First","Key Second"],"different positions are not a tie")
  await refresh([])
  await refresh([[...a,at(6)],[...b,at(6.000002)],[...c,at(6.000004)]])
  assert.deepEqual(await labels(),["Guide Here","Key First","Key Second"],"respect differences beyond one micrometre")
  await refresh([])
  await refresh([[...c,at(6)],[...b,at(6)],[...a,at(6)]])
  const key=await rows.nth(1).elementHandle()
  await key.focus()
  const jitter=[[...c,at(6)],[...a,at(6+1e-12)],[...b,at(6+2e-12,47+1e-14)]]
  assert.deepEqual(await refresh(jitter),[19,85,52],"leave the engine catalog in its latest order")
  assert.deepEqual(await labels(),["Key Second","Key First","Guide Here"],"GPS must not shuffle objects at the same point")
  assert.ok(await key.evaluate(button=>button.isConnected && button===document.activeElement),"keep the focused button")
  await refresh([[27,"Coin","New",at(1)],[...c,at(6)],[52,"Open key","Updated",at(6)]])
  assert.deepEqual(await labels(),["Key Second","Open key Updated","Coin New"],"refresh text, remove the departed guide and append the closer coin")
  await refresh([])
  assert.equal(await rows.count(),0)
  // Objects at the same point can differ in the last decimal places
  // on a new fix. Match the engine's equal-distance tie break on entry.
  await refresh([[...a,at(6)],[...c,at(6+1e-9,47+1e-14)],[...b,at(7,47.00001)]])
  assert.deepEqual(await labels(),["Key Second","Guide Here","Key First"],"restore object number order for rounding ties only")
  await refresh([])
  await refresh([c,b,a])
  assert.deepEqual(await labels(),["Key Second","Key First","Guide Here"])
  await refresh([[...a,at(5)],[...c,at(5+1e-12)],[...b,at(5+2e-12)]])
  await rows.nth(1).tap({timeout:5000})
  await page.locator("#id-detailscreen").waitFor({timeout:5000})
  assert.equal(await page.locator("#id-detailscreen-desc").textContent(),"First","activate the object under the finger")
  await page.keyboard.press("Escape")
  await list.waitFor({timeout:5000})
  assert.deepEqual(await labels(),["Key Second","Key First","Guide Here"],"Back keeps the same objects in order")
  await page.locator('.mobile-category-bar button[data-category="3"]').tap({timeout:5000})
  await page.locator('#id-listscreen[data-category="3"]').waitFor({timeout:5000})
  // A key leaves during Inventory and returns alongside a closer item.
  await refresh([a,b])
  await refresh([[27,"Coin","New",at(1)],...jitter])
  await page.locator('.mobile-category-bar button[data-category="2"]').tap({timeout:5000})
  await rows.nth(3).waitFor({timeout:5000})
  assert.deepEqual(await labels(),["Key First","Guide Here","Coin New","Key Second"],"keep survivors and append both arrivals in their current order")
  await refresh([])
  await refresh([a])
  await refresh([[...b,at(1)],[...c,at(1+1e-12)],[...a,at(8)]])
  assert.deepEqual(await labels(),["Guide Here","Key Second","Key First"],"break same-point ties among new arrivals only")
  console.log("You see kept visible rows, current details and focus, and ordered arrivals and re-entry")
}

// Exercise the actual stack with a slow destination. A hide and a show in
// the same turn must not reveal or focus the underlying list in between.
async function checkScreenChanges(page) {
  const changes=await page.evaluate(async()=>{
    const screens=window.require("lib/m_scr")
    const shown=[]
    const draw=(name,level,prepare)=>({
      object:window.$("<div>").text(name),level,prepare,onvisible(){shown.push(name)}
    })
    const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve))
    const list=draw("list",screens.LEVEL_2ND)
    const detail=draw("detail",screens.LEVEL_3RD)
    const popup=draw("question",screens.LEVEL_TOP)
    screens.Show(list)
    screens.Show(detail)
    screens.Show(popup)
    for(let i=0;!shown.includes("question") && i<40;i++)await frame()
    const first=shown.slice()
    shown.length=0
    let release
    const ready=new Promise(resolve=>release=resolve)
    const next=draw("message",screens.LEVEL_TOP,()=>ready)
    screens.Hide(popup)
    screens.Clear(screens.LEVEL_3RD)
    screens.Show(next)
    await frame();await frame();await frame()
    const held=popup.object.is(":visible")
    release()
    for(let i=0;!shown.includes("message") && i<40;i++)await frame()
    screens.Hide(next)
    for(let i=0;!list.object.is(":visible") && i<40;i++)await frame()
    const late=draw("discarded",screens.LEVEL_TOP,()=>new Promise(resolve=>setTimeout(resolve,80)))
    screens.Show(late)
    await frame()
    screens.Clear()
    await new Promise(resolve=>setTimeout(resolve,120))
    return {first,held,shown,discarded:late.object[0].isConnected}
  })
  assert.deepEqual(changes,{first:["question"],held:true,shown:["message","list"],discarded:false})
}

async function run(engine,url) {
  const browser=await engine.launch()
  try {
    const page=await browser.newPage({...devices["iPhone 13"],viewport:{width:393,height:696},
      reducedMotion:"no-preference",serviceWorkers:"block",deviceScaleFactor:1,
      geolocation:{latitude:48.01,longitude:1,accuracy:5},permissions:["geolocation"]})
    page.setDefaultTimeout(35000)
    const errors=[]
    page.on("pageerror",error=>errors.push(error.message))
    // The test browser blocks service workers. Never let its artificial
    // offline setup failures enter the live sandbox inbox.
    await page.addInitScript(()=>localStorage.setItem("player.autoReports.v1","off"))
    await page.route("**/*",route=>{
      const link=route.request().url()
      if(route.request().method()==="POST")return route.abort()
      return link.startsWith(url)||link.startsWith("blob:"+url)?route.continue():route.abort()
    })
    await page.goto(url,{waitUntil:"domcontentloaded"})
    const jpeg=await page.evaluate(()=>{
      const c=document.createElement("canvas")
      c.width=176
      c.height=210
      return c.toDataURL("image/jpeg").split(",")[1]
    })
    // The dialog is created before the queued poster. Check that intermediate
    // state even when the browser can fit both changes in a single paint.
    await page.evaluate(()=>{
      const observer=new MutationObserver(()=>{
        const panel=document.getElementById("emulator-panel")
        if(!panel)return
        observer.disconnect()
        window.emptyPlayerVisible=!panel.querySelector("#id-splashscreen") &&
          !!panel.offsetWidth && getComputedStyle(panel).visibility==="visible"
      })
      observer.observe(document.body,{childList:true,subtree:true})
    })
    const fc=page.waitForEvent("filechooser")
    await page.locator("#id-start-choose").tap()
    await (await fc).setFiles({name:"trail.gwc",mimeType:"application/octet-stream",buffer:cartridge(Buffer.from(jpeg,"base64"))})
    await page.waitForFunction(()=>window.require?.defined?.("lib/m_wig"))
    await page.evaluate(()=>{
      const media=window.require("lib/m_wig")
      const original=media.getImage
      let first=true
      window.framesSeen={}
      media.getImage=function(id,done){
        return original.call(this,id,(...args)=>{
          if(first && args[0]){
            first=false
            setTimeout(()=>done(...args),300)
          } else done(...args)
        })
      }
      window.gaps=[]
      function sample(){
        const current=document.querySelector("#id-emul > :is(#id-splashscreen,#id-messagebox,#id-getinput):not([hidden])")
        // The file picker can return before the poster is mounted. The
        // welcome screen is still up at that point, with no game underneath.
        const welcome=document.querySelector("#id-start:not([hidden])")
        if (!current && !welcome?.offsetWidth) window.gaps.push("missing screen")
        if (current && getComputedStyle(document.getElementById("id-emap")).visibility!=="hidden")
          window.gaps.push(current.id)
        for(const img of document.querySelectorAll("#id-messagebox-img,#id-getinput-img")){
          if(!img.closest('[hidden]') && img.parentElement.getBoundingClientRect().width){
            const {x,y,width,height}=img.getBoundingClientRect()
            const arr=window.framesSeen[img.id]??=[]
            arr.push([x,y,width,height,img.naturalWidth])
          }
        }
        if(!window.stopSampling)requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await page.locator("#id-splashscreen-play").tap()
    assert.equal(await page.evaluate(()=>window.emptyPlayerVisible),false,"no empty player before the first poster")
    for(const id of ["id-messagebox","id-getinput"]){
      const pic=page.locator("#"+id+"-img")
      await pic.waitFor()
      await pic.evaluate(img=>img.decode())
      await page.locator("#"+id+":not([data-enter])").waitFor()
      // WebKit on busy CI runners can deliver just one paint before the
      // entrance timer finishes. Retain all samples, including that first one.
      await page.waitForFunction(id=>window.framesSeen[id+"-img"]?.length>=2,id,{timeout:8000})
      const frames=await page.evaluate(id=>window.framesSeen[id+"-img"],id)
      assert.ok(frames?.length>=2,id+" should be visible for multiple frames")
      for(const [x,y,width,height,naturalWidth] of frames) {
        assert.equal(naturalWidth,176,id+" appeared before the picture")
        assert.deepEqual([x,y,width,height],frames[0].slice(0,4),id+" moved during entrance")
        assert.ok(width>0 && height>0)
      }
      console.log(id,frames.length,"steady frames",frames[0])
      if (id==="id-messagebox") {
        const body=page.locator("#id-messagebox .wig-message-body")
        await body.evaluate(el=>{
          const extra=document.createElement("p")
          extra.id="test-long-description"
          extra.textContent="Follow the trail to the next stop. ".repeat(60)
          el.append(extra)
        })
        const track=page.locator("#id-messagebox > .wig-scroll-track")
        await track.waitFor()
        const rail=await track.boundingBox(), picture=await pic.boundingBox()
        assert.ok(rail.x>=picture.x+picture.width-1,"scroll track must stay beside the picture")
        await body.evaluate(el=>el.scrollTop=el.scrollHeight)
        await page.waitForFunction(()=>parseFloat(document.querySelector("#id-messagebox .wig-message-body").style.getPropertyValue("--fade-below"))===0)
        await page.locator("#test-long-description").evaluate(el=>el.remove())
        await track.waitFor({state:"hidden"})
      }
      await page.locator(id==="id-messagebox"?"#id-messagebox-button-1":"#id-getinput-choice-1").tap()
    }
    const field=page.locator("#id-getinput-value")
    await field.fill("Pine")
    await page.locator("#id-getinput:not([data-enter])").waitFor()
    const rect=()=>page.evaluate(()=>["#header","#emulator-panel","#id-getinput-value","#id-getinput-back","#id-emap"].map(sel=>{
      const el=document.querySelector(sel),r=el.getBoundingClientRect()
      return [sel, Math.round(r.y-visualViewport.offsetTop),Math.round(r.bottom-visualViewport.offsetTop),getComputedStyle(el).visibility]
    }))
    const start=await rect()
    // H4 leaves Cancel at the screen edge. Only the question scrolls
    // above the keyboard. The standard player lifts the entire panel.
    const h4=new URL(url).hostname==="sandbox.wherigo-explorer.pages.dev"
    assert.equal(await page.locator("html[data-h4]").count(),h4?1:0)
    const keyboard=async (height,top)=>{
      await page.evaluate(([height,top])=>{
        Object.defineProperties(visualViewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:top}})
        visualViewport.dispatchEvent(new Event("resize"))
        visualViewport.dispatchEvent(new Event("scroll"))
      },[height,top])
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    }
    for(const [h,y] of [[350,0],[317,58],[228,56],[261,0],[325,0]]){
      await keyboard(h,y)
      const [header,panel,input,cancel,map]=await rect()
      assert.equal(map[3],"hidden")
      assert.equal(header[1],0)
      assert.equal(panel[1],header[2])
      assert.equal(panel[2],h4?start[1][2]:h)
      assert.deepEqual(input,start[2],"typed answers should stay still")
      if(h4) assert.deepEqual(cancel,start[3],"H4 Cancel stays at the screen edge")
      else assert.ok(cancel[2]<=h,"Cancel must fit in a short question")
      const question=await page.locator("#id-getinput-prompt").boundingBox()
      assert.ok(question.y+question.height-y<=Math.min(h,cancel[1]),"two lines should clear Cancel")
      assert.equal(await field.inputValue(),"Pine")
    }
    // Done can blur the field before Safari sends a single resize event.
    await field.blur()
    for (const size of [null,[385,21],[496,10],[696,0]]) {
      if (size) await keyboard(...size)
      const now=await rect()
      assert.deepEqual(now[3],start[3],"Cancel returns on blur without following dismissal frames")
      assert.deepEqual(now[2],start[2],"Done leaves the answer in place")
    }
    await field.focus()
    await keyboard(325,0)
    if(h4) {
      assert.deepEqual((await rect())[3],start[3],"H4 Cancel stays still when the keyboard reopens")
      assert.ok(start[3][2]<=start[1][2],"Cancel must fit after dismissal")
    } else assert.ok((await rect())[3][2]<=325,"Cancel is reachable after reopening the keyboard")
    // The keyboard, scrolling a long question and selecting a word must not
    // move the input. Only the question and its optional picture scroll.
    const prompt=page.locator("#id-getinput-prompt")
    assert.ok((await prompt.boundingBox()).y >= start[2][2],"answer field above the question")
    await prompt.evaluate(p=>p.textContent=p.textContent.repeat(12))
    await keyboard(261,28)
    const body=page.locator(".wig-question-body")
    const scrolled=await body.evaluate(el=>{el.scrollTop=80;return el.scrollTop})
    assert.ok(scrolled>0,"long question scrolls independently")
    await field.selectText()
    await keyboard(240,9)
    assert.deepEqual((await rect())[2],start[2],"answer stays put through selection and panning")
    assert.equal(await page.evaluate(()=>document.getElementById("id-emul").scrollTop),0)
    assert.equal(await field.inputValue(),"Pine")
    await page.evaluate(()=>{
      const frames=window.confirmationFrames=[]
      const mounted=new Set()
      function record() {
        const text=document.querySelector("#id-messagebox:not([hidden]) .wig-text")
        if (text) {
          const buttons=Array.from(document.querySelectorAll("#id-messagebox .wig-message-actions button"))
          if (buttons.length!==2 || buttons.some(button=>
            !button.offsetWidth || getComputedStyle(button).visibility==="hidden" ||
            button.getBoundingClientRect().bottom-visualViewport.offsetTop>visualViewport.height+1))
            window.partialConfirmation={height:visualViewport.height,offset:visualViewport.offsetTop,
              scale:visualViewport.scale,bottoms:buttons.map(b=>b.getBoundingClientRect().bottom)}
          mounted.add(text)
          frames.push([mounted.size,...[text,...buttons].map(node=>
            Math.round(node.getBoundingClientRect().top-visualViewport.offsetTop))])
        }
        if (!window.stopSampling) requestAnimationFrame(record)
      }
      requestAnimationFrame(record)
    })
    await page.locator("#id-getinput-submit").tap()
    // Simulate the keyboard independently of the next card. A fast reply
    // must not show the text while the actions are still behind the keyboard.
    // Stretch one dismissal past the picture timeout to cover slower devices.
    for(const [h,y] of [[310,72],[440,42],[640,10],[696,0]]){
      await page.waitForTimeout(engine===webkit?275:100)
      await keyboard(h,y)
      const edge=await page.evaluate(()=>["#header","#emulator-panel"].map(sel=>
        Math.round(document.querySelector(sel).getBoundingClientRect().top-visualViewport.offsetTop)))
      assert.deepEqual(edge,[0,start[1][1]],"confirmation stays aligned while the keyboard dismisses")
    }
    await page.locator("#id-messagebox:not([data-enter])").filter({hasText:"Hello Pine"}).waitFor()
    assert.deepEqual(await page.locator("#id-messagebox .wig-message-actions button").allTextContents(),["Yes","No"])
    assert.equal(await page.evaluate(()=>window.partialConfirmation),undefined,"all choices visible with first text")
    const confirmation=await page.evaluate(()=>window.confirmationFrames)
    assert.ok(confirmation.length>1,"observe both keyboard dismissal and the final confirmation")
    const last=confirmation.at(-1)
    assert.equal(last[0],1,"mount the confirmation only once")
    for (const frame of confirmation)
      assert.deepEqual(frame,last,"show confirmation text and actions only at their final positions")
    assert.deepEqual(await page.evaluate(()=>Array.from(new Set(window.gaps))),[],"no map or intermediate screen during chained prompts")
    const stale=await page.evaluate(()=>{
      window.stopSampling=true
      const media=window.require("lib/m_wig"),tpl=window.require("lib/m_tpl")
      const orig=media.getImage
      const target=document.createElement("img")
      target.id="paired-check-img"
      target.hidden=true
      document.body.append(target)
      const jobs=[]
      media.getImage=(id,done)=>jobs.push(done)
      const set=value=>tpl.setimage({id:"paired-check",media:value})
      const first="data:image/png,first",second="data:image/png,second"
      try {
        set(901)
        set(902)
        jobs[1](second)
        jobs[0](first)
        const updated=target.getAttribute("src")===second
        set(null)
        const cleared=!target.hasAttribute("src")
        set(903)
        set(null)
        jobs[2](first)
        return [updated,cleared,!target.hasAttribute("src")]
      } finally {media.getImage=orig;target.remove()}
    })
    assert.deepEqual(stale,[true,true,true],"the latest picture, including an empty one, must win")
    const detail=await page.evaluate(()=>{
      const tpl=window.require("lib/m_tpl")
      const media=window.require("lib/m_wig")
      const old=media.getImage
      const el=document.createElement("div")
      el.id="id-detailscreen"
      el.innerHTML='<div class="wig-image-container"></div>'
      document.body.append(el)
      try {
        const set=id=>tpl.setimage({id:el.id,media:id})
        media.getImage=(_,done)=>done("data:image/png,added")
        set(910)
        const added=el.querySelector("img")?.getAttribute("src")==="data:image/png,added"
        set(null)
        return added&&!el.querySelector("img")
      } finally {el.remove();media.getImage=old}
    })
    assert.ok(detail,"inventory image can appear and disappear on an open item")
    const audio=await page.evaluate(()=>{
      const api=window.WherigoPlayerUI
      const states=[]
      const session={type:"auto"}
      Object.defineProperty(navigator,"audioSession",{value:session,configurable:true})
      api.requestGameAudio()
      states.push(session.type)
      session.type="playback"
      api.requestGameAudio()
      states.push(session.type)
      Object.defineProperty(navigator,"audioSession",{get(){throw Error("Unavailable")},configurable:true})
      api.requestGameAudio()
      delete navigator.audioSession
      return states
    })
    assert.deepEqual(audio,["ambient","playback"])
    await page.locator("#id-messagebox-button-1").focus()
    await page.keyboard.press("Escape")
    assert.ok(await page.locator("#id-messagebox").isVisible())
    await page.locator("#id-messagebox-button-1").tap()
    await page.locator("#id-messagebox").waitFor({state:"hidden"})
    assert.ok(await page.locator("#id-emap").isVisible())
    assert.ok(await page.evaluate(()=>window.require("lib/m_emu").isPlaying()))
    // Use the packaged CSS, including on live builds. A portrait tablet
    // gets the desktop column with tabs, even after answering on a phone.
    await page.evaluate(()=>{
      delete visualViewport.height
      delete visualViewport.offsetTop
    })
    const inventoryTab = page.locator('.mobile-category-bar button[data-category="3"]')
    await inventoryTab.tap()
    const second = page.locator("#id-listscreen-items-1")
    await second.focus()
    await page.keyboard.press("Enter")
    const arrow = page.locator("#screen-bar .screen-back")
    await arrow.waitFor({timeout:5000})
    assert.ok(await arrow.evaluate(el=>el===document.activeElement),"keyboard entry focuses Back")
    await page.evaluate(()=>window.jQuery("#emulator-panel").find(":tabbable").last()[0].focus())
    await page.keyboard.press("Tab")
    assert.ok(await arrow.evaluate(el=>el === document.activeElement))
    await page.keyboard.press("Tab")
    assert.ok(await page.evaluate(()=>document.activeElement === window.jQuery("#emulator-panel").find(":tabbable")[0]))
    await page.keyboard.press("Shift+Tab")
    assert.ok(await arrow.evaluate(el=>el === document.activeElement))
    await page.keyboard.press("Enter")
    await page.waitForFunction(()=>document.activeElement.id === "id-listscreen-items-1",null,{timeout:5000})
    await page.keyboard.press("Enter")
    await page.locator("#id-detailscreen").waitFor()
    await page.keyboard.press("Escape")
    await page.waitForFunction(()=>document.activeElement.id === "id-listscreen-items-1",null,{timeout:5000})
    await page.keyboard.press("Escape")
    await page.locator("#id-listscreen").waitFor({state:"hidden",timeout:5000})
    assert.ok(await page.evaluate(()=>window.require("lib/m_emu").isPlaying()))
    // Two separate presses can arrive before the first screen change commits.
    await inventoryTab.tap()
    await second.focus()
    await page.keyboard.press("Enter")
    await arrow.waitFor({timeout:5000})
    assert.ok(await arrow.evaluate(el=>el===document.activeElement),"keyboard entry focuses Back")
    await page.evaluate(()=>{
      for (let i=0;i<2;i++)
        document.activeElement.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}))
    })
    await page.locator("#id-detailscreen").waitFor({state:"hidden",timeout:5000})
    await page.locator("#id-listscreen").waitFor({state:"hidden",timeout:5000})
    assert.ok(await page.evaluate(()=>window.require("lib/m_emu").isPlaying()))
    await page.setViewportSize({width:820,height:1060})
    await page.locator('html[data-desktop-layout="sheet"]').waitFor({timeout:5000})
    const inventory=page.locator('.mobile-category-bar button[data-category="3"]')
    await inventory.click({timeout:5000})
    await page.locator('#id-listscreen[data-category="3"]').waitFor({timeout:5000})
    // Keep the same inventory open when the browser takes space and gives it
    // back. Explorer also docks the tablet column on narrow touch landscapes.
    const explorer=await page.locator('html[data-layout-key="explorer-layout-mode"]').count()
    const sizes=[[535,970],[820,1060]]
    if (explorer) sizes.push([1024,740],[735,755],[735,670],[689,620],[1024,740])
    for(const [width,height] of sizes){
      await page.setViewportSize({width,height})
      await page.waitForFunction(()=>window.webwigoSheetLayout(),null,{timeout:5000})
      await page.locator('#id-listscreen[data-category="3"]').waitFor({timeout:5000})
      const tabs=page.locator(".mobile-category-bar")
      await tabs.waitFor({timeout:5000})
      // WebWigo deliberately floats the column 12px from the right and
      // 14px off the bottom. Its compact phone bar and Explorer sit flush.
      const floating=!explorer && width>700
      const right=width-(floating?12:0), bottom=height-(floating?14:0)
      await page.waitForFunction(({right,bottom})=>{
        const box=document.querySelector(".mobile-category-bar").getBoundingClientRect()
        return Math.abs(box.right-right)<=1 && Math.abs(box.bottom-bottom)<=1
      },{right,bottom},{timeout:5000})
      assert.equal(await tabs.locator("button:visible").count(),4)
      if (explorer) await page.waitForFunction(()=>{
        const map=document.querySelector("#id-emap").getBoundingClientRect()
        const buttons=document.querySelector(".adventure-map-controls").getBoundingClientRect()
        return Math.round(buttons.left-map.left)===12 && Math.round(buttons.top-map.top)===12
      },null,{timeout:5000})
    }
    await page.setViewportSize({width:1366,height:768})
    await page.locator('html[data-desktop-layout="window"]').waitFor({timeout:5000})
    // A swipe in the floating title bar must not also dismiss the list.
    await page.locator("#emulator-panel > .ui-dialog-titlebar").evaluate(title=>{
      for(const [type,y] of [["pointerdown",75],["pointerup",125]])
        title.dispatchEvent(new PointerEvent(type,{pointerType:"touch",clientY:y,bubbles:true}))
    })
    assert.ok(await second.isVisible(),"a floating window drag must keep the list open")
    await second.focus()
    await page.keyboard.press("Enter")
    await page.locator("#emulator-panel .window-back").waitFor({timeout:5000})
    await page.locator("#id-detailscreen").waitFor({timeout:5000})
    await page.keyboard.press("Escape")
    await page.waitForFunction(()=>document.activeElement.id === "id-listscreen-items-1",null,{timeout:5000})
    await page.setViewportSize({width:820,height:1060})
    await page.locator('html[data-desktop-layout="sheet"]').waitFor({timeout:5000})
    await checkNearbyOrder(page)
    await checkScreenChanges(page)
    await checkReloadFixes(browser,url,explorer)
    assert.deepEqual(errors,[])
    console.log(engine.name(),"passed pictures, command, keyboard, media order and audio preference")
  } finally {await browser.close()}
}

async function main() {
  const target=process.argv[2] || path.join(root,"dist")
  const server=target.startsWith("https://")?null:await serve(path.resolve(target))
  try{
    const url=server?"http://127.0.0.1:"+server.address().port+"/":target
    console.log("Checking",target)
    for(const engine of [chromium,webkit])await run(engine,url)
  }finally{server?.close()}
}
module.exports={serve,cartridge}
if (require.main===module) main().catch(err=>{console.error(err);process.exitCode=1})
