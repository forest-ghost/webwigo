// Presentation for the pinned WebWigo embed and compatible Foundation web hosts.
// Read the cartridge's output and delegate to its existing Check position button.
// The player remains responsible for location, gameplay, inventory and reveals.
const meter=`<svg width="100%" height="100%" viewBox="0 0 887 887">
  <defs>
    <linearGradient id="tg-lcd" x2="0" y2="1"><stop stop-color="#062e2c"/><stop offset="1" stop-color="#024644"/></linearGradient>
  </defs>
  <path fill="url(#tg-lcd)" d="M272 309Q276 285 307 285H590Q623 285 628 311L638 365Q645 393 606 393H287Q251 393 259 361Z"/>
  <text class="tg-digits" x="445" y="369" text-anchor="middle" fill="#ffefbb" font-family="Consolas,monospace" font-size="89" font-weight="bold"></text>
</svg>`;
const dial=`<svg width="100%" height="100%" viewBox="0 0 887 887">
  <defs>
    <linearGradient id="tg-paper" x2=".95" y2=".3"><stop stop-color="#fee7be"/><stop offset=".6" stop-color="#ffe7c0"/><stop offset="1" stop-color="#ffe7be"/></linearGradient>
    <radialGradient id="tg-hub" cx="31%" cy="26%" r="70%"><stop stop-color="#ffad41"/><stop offset=".46" stop-color="#ff670e"/><stop offset="1" stop-color="#d13d04"/></radialGradient>
  </defs>
  <path fill="url(#tg-paper)" d="M416 312Q436 305 458 312L475 640Q469 681 421 674Q381 650 401 577Z"/>
  <g class="tg-needle">
    <path fill="#8e6139" opacity=".34" d="M419 620L440 330L466 617Z"/>
    <path fill="#043637" stroke="#081e20" stroke-width="7" stroke-linejoin="round" d="M406 618L432 324Q433 319 435 324L454 620Z"/>
    <path fill="#38807b" d="M413 587L432 340L419 578Z"/>
    <path fill="#062427" d="M434 350L450 605L437 594Z"/>
  </g>
  <circle cx="434" cy="628" r="36" fill="#604121" opacity=".42"/>
  <circle cx="431" cy="623" r="33" fill="#06272a" stroke="#0d1915" stroke-width="5"/>
  <circle cx="430" cy="621" r="28" fill="url(#tg-hub)" stroke="#a93908" stroke-width="3"/>
  <path d="M406 622Q409 593 438 597" stroke="#ffe798" stroke-linecap="round" stroke-width="4" fill="none"/>
</svg>`;

// Both WebWigo and Foundation display ordinary local PNGs in their prompts.
// Enhance only the current prompt. Continue always stays in the player's hands.
function watchPoster(doc,screen,selector,enhance){
  let current,source,controller,dispose;
  function clear(){
    controller?.abort();
    dispose?.();dispose=null;
    current=source=null;
  }
  async function update(){
    const img=screen.querySelector(selector);
    const url=img?.getAttribute("src");
    if(img===current&&source===url)return;
    clear();
    current=img;source=url;
    if(!url?.startsWith("blob:"))return;
    controller=new AbortController();
    const {signal}=controller;
    try{
      if(new URL(url).origin!==doc.location.origin)return;
      const response=await doc.defaultView.fetch(url,{signal});
      const size=Number(response.headers.get("content-length"));
      if(!response.ok||size<63||size>WherigoFieldMedia.maximum||!response.headers.get("content-type")?.startsWith("image/png"))return;
      const info=WherigoFieldMedia.unpack(new Uint8Array(await response.arrayBuffer()));
      if(!signal.aborted&&img.isConnected&&info)dispose=enhance(img,info);
    }catch{/* Unsupported enhancements leave the ordinary poster and text intact. */}
  }
  const observer=new MutationObserver(update);
  observer.observe(screen,{childList:true,subtree:true,attributes:true,attributeFilter:["src","hidden"]});
  update();
  return ()=>{observer.disconnect();clear();};
}

function watchVideos(doc,screen){
  return watchPoster(doc,screen,'#id-messagebox:not([hidden]) #id-messagebox-img',(img,info)=>{
    if((!info.data&&!info.url)||img.closest(".skin-cinema"))return;
    const view=WherigoFieldMedia.render(img.parentElement,info);
    img.hidden=true;
    return ()=>{
      const player=view.querySelector("video");
      if(player){player.pause();player.removeAttribute("src");player.load();}
      view.remove();img.hidden=false;
    };
  });
}
function addStyles(doc){
  const style=doc.createElement("link");
  style.rel="stylesheet";
  style.href=new URL("./player-ui.css",import.meta.url).href;
  doc.head.append(style);
  return style;
}

// A standalone host keeps its own menus. Its game screen can be mounted
// again after a stop, a restore or loading a different cartridge.
export function attachFieldPlayer(doc){
  const style=addStyles(doc);
  let screen,stopVideo,stopTools;
  function sync(){
    const next=doc.getElementById("id-emul");
    if(screen===next)return;
    stopVideo?.();stopTools?.();screen=next;
    if(!screen)return;
    stopVideo=watchVideos(doc,screen);
    stopTools=watchPoster(doc,screen,'#id-detailscreen:not([hidden])[data-category="3"] #id-detailscreen-img',(img,info)=>{
      if(info.data||info.url||img.closest("#id-detailscreen")?.querySelector(".wig-instrument"))return;
      const name=screen.querySelector("#id-detailscreen-name")?.textContent.trim();
      const mode=["cardinal","eight","degrees"].includes(info.type)?"compass":info.type;
      return instrument(doc,screen,mode,info.type,name);
    });
  }
  const observer=new MutationObserver(sync);
  observer.observe(doc.body,{childList:true,subtree:true});
  sync();
  return ()=>{observer.disconnect();stopTools?.();stopVideo?.();style.remove();};
}

export function attachPlayerUI(doc,mode,exit,compassMode){
  const header=doc.getElementById("header"),screen=doc.getElementById("id-emul");
  const style=addStyles(doc);
  function compact(b){
    b.textContent="Builder";
    b.title="Back to Builder";
    b.setAttribute("aria-label",b.title);
    b.classList.add("recipe-return");
  }
  function controls(){
    const back=header.querySelector(":scope > .embed-exit");
    if(back&&!back.classList.contains("recipe-return"))compact(back);
    // Mobile detail screens swap the toolbar for their own navigation.
    const bar=header.querySelector("#screen-bar");
    if(!bar||bar.querySelector(".embed-exit"))return;
    const extra=doc.createElement("button");
    extra.type="button";
    extra.className="embed-exit";
    compact(extra);
    const icon=doc.createElement("i");
    icon.className="fa fa-pencil-square-o";
    icon.setAttribute("aria-hidden","true");
    extra.prepend(icon);
    extra.onclick=exit;
    bar.append(extra);
  }
  const nav=new MutationObserver(controls);
  nav.observe(header,{childList:true,subtree:true});
  controls();
  const stopVideo=screen&&watchVideos(doc,screen);
  const name=searchItems[mode];
  const stopTool=screen&&name&&instrument(doc,screen,mode,compassMode,name);
  return ()=>{stopTool?.();stopVideo?.();nav.disconnect();style.remove();};
}

function instrument(doc,screen,mode,compassMode,name){
  const item=doc.createElement("button");
  item.type="button";
  item.className="recipe-instrument";
  item.setAttribute("aria-label",name+" · Check position");
  const compass=mode==="compass" && compassTool.face(compassMode,null,doc);
  if(compass)item.append(compass);
  else item.innerHTML=mode==="reverse"?meter:dial;
  const digits=item.querySelector("text");
  function command(){
    const detail=screen.querySelector('#id-detailscreen[data-category="3"]');
    if(detail?.querySelector("#id-detailscreen-name")?.textContent.trim()!==name)return;
    return [...detail.querySelectorAll("#id-detailscreen-items button:enabled")]
      .find(b=>b.textContent.trim()==="Check position");
  }
  item.onclick=()=>command()?.click();
  function decorate(){
    for(const row of screen.querySelectorAll('#id-listscreen[data-category="3"] .wig-list-item')){
      row.classList.toggle("recipe-instrument-row",!row.querySelector("img")&&row.querySelector(".wig-list-name")?.textContent.trim()===name);
      if(compass&&row.classList.contains("recipe-instrument-row")&&!row.querySelector(".compass-face"))
        row.prepend(compassTool.face(compassMode,null,doc));
    }
    if(!command()){item.remove();return;}
    const label=screen.querySelector("#id-detailscreen-desc").textContent.trim();
    if(compass)compassTool.point(compass,label);
    else if(digits){
      const text=label.match(/^([\d.]+ (?:m|ft)) from the final$/)?.[1]||"— — m";
      if(digits.textContent!==text){
        digits.textContent=text;
        digits.setAttribute("font-size",Math.min(83,Math.floor(548/text.length)));
      }
    }else item.dataset.reading=["Warmer","Colder","Same temperature"].includes(label)?label:"";
    if(!item.isConnected)screen.querySelector("#id-detailscreen-name").after(item);
  }
  const watch=new MutationObserver(decorate);
  const image=doc.createElement("img");
  function show(){
    screen.dataset.instrument=mode;
    watch.observe(screen,{subtree:true,childList:true,characterData:true});
    decorate();
  }
  if(compass)show();
  else{
    image.onload=show;
    image.src=new URL("../images/field-instruments.webp",import.meta.url).href;
  }
  return ()=>{image.onload=null;watch.disconnect();item.remove();delete screen.dataset.instrument;};
}
