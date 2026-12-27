// Package the local player first. Only generated cartridges and temporary browser profiles are used.
const {test}=require("node:test"),assert=require("node:assert/strict"),path=require("node:path");
const {chromium,webkit}=require("playwright");
const {serve}=require("../tools/player-tests.cjs");
const {compiled}=require("./fixtures/cartridges.cjs");
async function launch(t,engine,script){
 const server=await serve(path.resolve(__dirname,"../dist"));
 t.after(()=>server.close());
 const browser=await engine.launch();
 t.after(()=>browser.close());
 const p=await browser.newPage({isMobile:true,hasTouch:true,reducedMotion:"reduce",permissions:["geolocation"],geolocation:{latitude:48,longitude:1,accuracy:7}});
 await p.route("https://tile.openstreetmap.org/**",r=>r.abort());
 await p.addInitScript(()=>{
   window.jobs=[];
   window.Worker=class extends Worker {
    postMessage(req,...args){if(req.args)jobs.push(req.args[0]);super.postMessage(req,...args)}
   };
   const put=IDBObjectStore.prototype.put;
   window.failures=["current"];
   IDBObjectStore.prototype.put=function(val,key){
    const req=put.apply(this,arguments);
    const kind=Array.isArray(key)?(key[0]===2?key[1]:key[0]):key;
    if(kind===failures[0] && (kind!=="pending" || val.step.action==="button")){
      failures.shift();
      const tx=this.transaction;
      req.addEventListener("success",()=>tx.abort(),{once:true});
    }
    return req;
   };
 });
 await p.goto("http://127.0.0.1:"+server.address().port+"/engine/index.html");
 const picker=p.waitForEvent("filechooser");
 await p.locator("#id-start-choose").tap();
 await (await picker).setFiles({name:"sample.gwc",mimeType:"application/octet-stream",buffer:compiled(Buffer.from(`
 require "Wherigo"
 cart=Wherigo.ZCartridge()
 cart.Name="Test"
 ${script}
 return cart`))});
 await p.locator("#id-splashscreen-play").tap();
 return p;
}
for(const engine of [chromium,webkit])test(engine.name()+" standalone engine waits for startup, receipt and checkpoint commits",{timeout:100000},async t=>{
 const p=await launch(t,engine,`
 function cart:OnStart()
   Wherigo.MessageBox{Text="Check one", Buttons={"OK"},Callback=function() Wherigo.MessageBox{Text="Check two"} end}
 end`);
 await p.waitForFunction(()=>document.querySelector("dialog[open]") || window.require("lib/m_emu").isPlaying());
 assert.equal(await p.evaluate(()=>window.require("lib/m_emu").isPlaying()),false);
 const retry=()=>p.getByText("Retry saving",{exact:true}).tap();
 await retry();
 await p.getByText("Check one",{exact:true}).waitFor();
 await p.evaluate(()=>failures.push("pending","current"));
 await p.locator("#id-messagebox-button-1").tap();
 await p.waitForSelector("dialog[open]");
 assert.equal(await p.evaluate(()=>jobs.includes("button")),false);
 await retry();
 await p.waitForFunction(()=>!failures.length && document.querySelector("dialog[open]"));
 await retry();
 await p.getByText("Check two",{exact:true}).waitFor();
 assert.equal(await p.evaluate(()=>jobs.filter(k=>k==="button").length),1);
 await p.reload();
 await p.locator("#id-start-resume").tap();
 await p.waitForSelector("dialog[open]");
 assert.equal(await p.evaluate(()=>window.require("lib/m_emu").isPlaying()),false);
 await retry();
 await p.getByText("Check two",{exact:true}).waitFor();
 const results=await p.evaluate(async()=>{
   const s=await import("/engine/js/foundation-save.mjs");
   const prior=await s.readSave();
   const stale={...prior,revision:"expired"};
   let conflict;
   try{await s.writeSave(new Uint8Array([1]),"stale","stale.gwc",{id:"other"},stale)}
   catch(e){conflict=e.name}
   const db=await new Promise((resolve,reject)=>{
     const request=indexedDB.open("webwigo-foundation-v1",1);
     request.onsuccess=()=>resolve(request.result);
     request.onerror=()=>reject(request.error);
   });
   await new Promise(resolve=>{
     const tx=db.transaction("saves","readwrite"),store=tx.objectStore("saves");
     store.put({game:"old",revision:"old"},"current");
     store.put("old","writer");
     tx.oncomplete=resolve;
   });
   db.close();
   const after=await s.readSave();
   return [conflict,after.id===prior.id,after.game!=="old"];
 });
 assert.deepEqual(results,["SaveConflictError",true,true]);
});

for(const engine of [chromium,webkit])test(engine.name()+" standalone countdown waits during failed storage",{timeout:100000},async t=>{
 const p=await launch(t,engine,`
 tm=Wherigo.ZTimer(cart)
 tm.Type="Countdown"
 tm.Duration=3
 function tm:OnTick() Wherigo.MessageBox{Text="Time elapsed"} end
 function cart:OnStart()
   tm:Start()
 end`);
 await p.waitForSelector("dialog[open]");
 await p.waitForTimeout(4500);
 await p.getByText("Retry saving",{exact:true}).tap();
 await p.waitForFunction(()=>window.require("lib/m_emu").isPlaying());
 await p.waitForTimeout(650);
 const label=p.getByText("Time elapsed",{exact:true});
 assert.ok(await label.isHidden(),"timer expired behind blocked save");
 await label.waitFor({timeout:12000});
});
