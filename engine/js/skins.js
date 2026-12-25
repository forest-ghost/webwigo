// UI-only adapter. Never infer progress, answers, GPS fixes or hidden targets.
window.skins=(()=>{
 const el=(tag,cls,text)=>{const n=document.createElement(tag);n.className=cls;if(text)n.textContent=text;return n};
 const btn=(cls,text,click)=>{const b=el('button',cls,text);b.type='button';b.onclick=click;return b};
 const gridIcon='<svg viewBox="0 0 20 20" aria-hidden="true" fill="currentColor"><rect width="8" height="8" rx="2"/><rect x="12" width="8" height="8" rx="2"/><rect y="12" width="8" height="8" rx="2"/><rect x="12" y="12" width="8" height="8" rx="2"/></svg>';
 let config,loadArt,hub,run,exit,waiting=false,playShort=false;
 let gps,previousOverrideDisabled;
 let orientation;
 let chosen;
 // Only an explicit file selection or the bundled bookmark can skip Play.
 // Consume the choice once so Stop, errors and restores cannot restart a game.
 function selectFile(handle){chosen=handle}
 async function openMenu(reader,player,storage,splash){
  const handle=reader.getHandle();
  if(!chosen||chosen!==handle)return;
  chosen=undefined;
  const cart=reader.getReader();
  if(!document.documentElement.hasAttribute("data-skin-autostart"))return;
  const program=cart.getEngineBytes?.();
  if(!program)return;
  const text=new TextDecoder().decode(program.subarray(0,262144));
  if(!text.includes('SkinMenu')||!text.includes('"gpsOnly":true'))return;
  if(!splash)return;
  splash.classList.add('skin-opening');
  try{
   // Never replace a different adventure. Resume only a byte-identical cartridge.
   const saves=await storage;
   let saved;
   if(await saves.hasSave()){
    saved=await saves.readSave();
    const prior=saved?.cartridge,blob=cart.getCartridgeBlob();
    if(!prior||prior.byteLength!==blob.size||saved.conversation||
       (saved.driftMode&&!['hybrid','notices'].includes(saved.driftMode)))return;
    const bytes=new Uint8Array(await blob.arrayBuffer());
    if(!new Uint8Array(prior).every((value,i)=>bytes[i]===value))return;
   }
   if(reader.getReader()===cart&&splash.isConnected&&!player.isPlaying())await player.Play(saved);
  }catch(error){console.warn('Use Play to start this cartridge.',error)}
  finally{splash.classList.remove('skin-opening')}
 }
 // Safari requires the request in the original user gesture, before Lua or a redraw.
 function askCompass(){
  const sensor=window.DeviceOrientationEvent;
  if(!window.isSecureContext||!sensor||!navigator.maxTouchPoints)return;
  try{
   orientation=Promise.resolve(sensor.requestPermission?.(true)??'granted').catch(()=>'denied');
  }catch{orientation=Promise.resolve('denied')}
 }
 function live(){
  const fix=gps?.getPlayerLocation();
  return gps&&!gps.isOverride()&&gps.IsEnabled()&&Number.isFinite(fix?.accuracy)&&
   Math.abs(fix.lat)<=90&&Math.abs(fix.lng)<=180&&!(fix.lat===0&&fix.lng===0);
 }
 function refreshGPS(){
  const status=document.querySelector('#skin-gps-status');
  if(!status||!gps)return;
  status.textContent=live()?'Live GPS · ±'+Math.round(gps.getPlayerLocation().accuracy)+' m':
   gps.IsEnabled()?'Waiting for live GPS…':'Allow location access to play.';
  const retry=document.querySelector('#skin-gps-retry');
  retry.hidden=gps.IsEnabled()||live();
 }
 function bindGPS(source){
  const toggle=document.getElementById('id-gps-override');
  if(gps){
   gps.off('evt-gps-fix evt-gps-on-off-status evt-gps-status',refreshGPS);
   if(toggle)toggle.disabled=previousOverrideDisabled;
  }
  gps=source;
  document.documentElement.toggleAttribute('data-live-skin',!!gps);
  if(!gps)return;
  if(toggle){previousOverrideDisabled=toggle.disabled;toggle.disabled=true}
  gps.on('evt-gps-fix evt-gps-on-off-status evt-gps-status',refreshGPS);
  if(gps.isOverride())gps.setOverride(false);
 }
 function reset(){
  window.orbitGuard.clear();
  window.roundup.clear();
  window.skinTrails.update(null);
  orientation=null;
  bindGPS(null);
  document.querySelector('#skin-home')?.remove();exit?.closest('li')?.remove();hub=config=loadArt=null;exit=null;playShort=false;
 }
 const command=text=>hub?.commands.find(c=>c.skinKey===text&&c.enabled&&!c.cmdwith);
 async function choose(text){
  const cmd=command(text);
  if(!cmd||waiting)return;
  if(config.gpsOnly&&config.tiles.some(t=>t.options.some(o=>o[1]===text))&&!live()){
   refreshGPS();
   document.querySelector('#skin-gps-status')?.focus();
   return;
  }
  const launch=config.tiles.find(t=>t.options.some(o=>o[1]===text));
  if(launch?.icon==='compass'){
   if(!orientation)askCompass();
  }else orientation=null;
  if(config.links.some(l=>l.kind==='video'&&l.key===text))playShort=Date.now();
  waiting=true;
  try{await run(hub.idx,cmd.idx)}
  catch(error){playShort=false;console.error('Games command failed',error)}
  finally{waiting=false}
 }
 async function goHome(){
  if(!hub||waiting)return;
  const prompt=document.querySelector('#id-messagebox:not([hidden])');
  if(prompt){
   // The only one-button notices in this cartridge are informational.
   const actions=prompt.querySelectorAll('.wig-message-actions button:not([hidden])');
   if(actions.length!==1||actions[0].disabled)return;
   const done=new Promise(resolve=>{
    const watch=new MutationObserver(()=>{if(!prompt.isConnected||prompt.hidden)finish(true)});
    function finish(ok){clearTimeout(timeout);watch.disconnect();resolve(ok)}
    const timeout=setTimeout(()=>finish(false),4000);
    watch.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden']});
   });
   actions[0].click();
   if(!await done||!hub)return;
  }
  if(command(config.exit))await choose(config.exit);
  else menu()
 }
 function catalog(items,dispatch,getImage,gpsSource,openDetail){
  const matches=items.filter(i=>i.skinMenu).map(i=>[i,readSkin(i)]).filter(([,s])=>s);
  if(matches.length!==1){reset();return items}
  const [found,spec]=matches[0];
  for(const t of spec.tiles)if(spec.gpsOnly&&t.icon===0&&t.feature==='roundup-v1'&&t.detail==='Field camera')t.icon='roundup';
  for(const t of spec.tiles)if(spec.gpsOnly&&t.icon===4&&t.detail==='Plasma cannon'&&t.options.some(o=>o[1]==='Launch_orbit'))t.icon='orbit';
  if(hub&&(hub.idx!==found.idx||hub.skinMenu?.json!==found.skinMenu?.json))reset();
  const initial=!hub;
  hub=found;config=spec;run=dispatch;loadArt=getImage;
  if(initial&&spec.gpsOnly)bindGPS(gpsSource);
  if(!exit){
   exit=btn('skin-exit menu-action','',goHome);
   exit.insertAdjacentHTML('afterbegin',gridIcon);
   exit.append(el('span','',spec.home));
   const li=el('li','skin-nav');li.append(exit);
   document.querySelector('#menu-left').prepend(li);
  }
  const active=!!command(spec.exit);
  const tracker=active&&spec.gpsOnly&&spec.tiles.find(t=>t.detail&&items.some(i=>i.name===t.detail));
  const current=tracker&&items.find(i=>i.name===tracker.detail);
  window.roundup.update(tracker?.icon==='roundup'?tracker:null,current,dispatch,live);
  window.orbitGuard.update(tracker?.icon==='orbit'?current:null,dispatch,live);
  window.skinTrails.prefer?.(tracker?.mapMode ?? spec.mapMode);
  window.skinTrails.update(tracker,current,openDetail);
  exit.setAttribute('aria-label',active?'Exit game and return to '+spec.home:spec.home);
  if(active)document.getElementById('skin-home')?.remove();
  else if(initial)menu();
  return items.filter(i=>i!==hub)
 }
 function showHub(id){
  if(!hub||Number(id)!==hub.idx)return false;
  menu();return true
 }
 function artwork(tile){
  if(tile.icon==='orbit')return artwork({...tile,icon:4});
  if(tile.icon==='roundup'){const badge=el('span','skin-art roundup');badge.innerHTML=wildArt('Camera');return badge}
  if(typeof tile.icon==='string'){
   const {art}=recipeCover({mode:tile.icon});art.className='skin-art '+tile.icon;return art;
  }
  const art=el('span','skin-art',tile.label[0]);art.setAttribute('aria-hidden','true');
  const id=hub.skinMenu?.art?.[tile.icon];
  if(id)loadArt(id,src=>{
   if(!src||! /^(blob:|data:image\/)/i.test(src))return;
   const image=el('img','');image.alt='';image.onload=()=>art.replaceChildren(image);image.src=src;
  });
  return art;
 }
 function menu(){
  if(!hub||document.getElementById('skin-home'))return;
  const spec=config,main=el('section','skin-home');main.id='skin-home';
  main.setAttribute('aria-label',spec.brand);
  main.dataset.layout=spec.layout;main.dataset.theme=spec.theme;
  main.style.setProperty('--skin-accent','#'+spec.accent);
  const inner=el('div','skin-inner');
  if(spec.eyebrow)inner.append(el('div','skin-eyebrow',spec.eyebrow));
  if(spec.logo==='wordmark'){
   const logo=el('img','skin-logo');logo.src='wherigo-skins.png';logo.alt=spec.brand;inner.append(logo);
  }else inner.append(el('div','skin-brand',spec.brand));
  const title=el('h1','skin-title',spec.title);
  const grid=el('div','skin-grid'),footer=el('div','skin-tools');
  const sub=el('div','skin-options');sub.hidden=true;
  for(const tile of spec.tiles){
   const {label,options}=tile;
   if(tile.icon==='roundup'&&spec.tiles.length===1){
    grid.classList.add('wild-sets');
    for(const [text,key] of options){
     const action=btn('skin-tile','',()=>choose(key));
     action.disabled=!command(key);
     const cover=el('div','wild-set');
     window.roundup.cover(cover,text);
     action.append(cover,el('span','skin-label',text));grid.append(action);
    }
    continue;
   }
   const b=btn('skin-tile','',()=>{
    if(tile.start)return choose(tile.start);
    if(options.length===1)return choose(options[0][1]);
    sub.replaceChildren();grid.hidden=true;footer.hidden=true;sub.hidden=false;title.textContent=label;
    for(const [text,key] of options){
     const action=btn('skin-opt',text,()=>choose(key));action.disabled=!command(key);sub.append(action);
    }
    sub.append(btn('skin-return','‹ All games',()=>{grid.hidden=false;footer.hidden=false;sub.hidden=true;title.textContent=spec.title;b.focus()}));
    sub.firstChild.focus();
   });
   b.disabled=tile.start?!command(tile.start):!options.some(([,k])=>command(k));
   const name=el('span','skin-label',label);
   if(tile.caption){
    const caption=el('small','',tile.caption);caption.id='skin-caption-'+grid.childElementCount;
    name.append(caption);b.setAttribute('aria-label',label);b.setAttribute('aria-describedby',caption.id);
   }
   b.append(artwork(tile),name);grid.append(b);
  }
  for(const link of spec.links){
   const tally=link.kind==='score'?(hub.description?.match(/\d+ \/ \d+/)?.[0]||'')+' ':'';
   const action=btn('skin-link',tally+link.label,()=>choose(link.key));
   action.disabled=!command(link.key);
   if(link.kind==='video')action.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1" y="4" width="22" height="16" rx="5" fill="#d43424"/><path fill="white" d="M10 8L17 12L10 16Z"/></svg>');
   if(link.kind==='score')action.insertAdjacentHTML('afterbegin','<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#ffb13b" stroke="#864d12" d="M12 1L15 8L23 9L17 15L19 23L12 19L5 23L7 15L1 9L9 8Z"/></svg>');
   footer.append(action);
  }
  const player=btn('skin-return',document.documentElement.dataset.skinReturn || 'Back to Explorer',()=>{main.remove();exit?.focus()});
  inner.append(title);
  if(spec.gpsOnly){
   const status=el('p','gps-label');status.id='skin-gps-status';status.tabIndex=-1;
   const retry=btn('skin-return','Retry location',()=>{gps.Start();refreshGPS()});
   retry.id='skin-gps-retry';retry.hidden=true;
   inner.append(status,retry);
  }
  inner.append(grid,sub,footer,player);main.append(inner);document.body.append(main);
  skinDisplay.paint(main,spec,hub.skinMenu?.art,loadArt);
  refreshGPS();
  if(spec.motion!=='none'&&!matchMedia('(prefers-reduced-motion: reduce)').matches)
   inner.animate([{opacity:.3,transform:spec.motion==='rise'?'translateY(24px)':'none'},{opacity:1,transform:'none'}],{duration:220});
  grid.querySelector('button:enabled')?.focus({preventScroll:true});
 }
 function detail(screen,item,field,fleet){
  if(!screen)return;
  if(!item.commands)return;
  for(const [i,c] of item.commands.entries())if(field.isCheck(c))screen.querySelector('#id-detailscreen-items-'+i)?.setAttribute('data-check-position','');
  const face=field.instrument(item);
  if(face)field.detail(screen,item);
  if(face&&config?.gpsOnly){
   const selected='Launch_'+face.type;
   const modes=config.tiles.find(t=>t.start&&t.options.some(([,k])=>k===selected));
   if(modes&&!screen.querySelector('.skin-precision')){
    const precision=el('select','skin-precision');
    precision.setAttribute('aria-label','Compass precision');
    for(const [title,key] of modes.options){
     const opt=new Option(title,key,false,key===selected);
     opt.disabled=!command(key);
     precision.add(opt);
    }
    precision.onchange=async()=>{const next=precision.value;precision.value=selected;await choose(next)};
    screen.append(precision);
   }
  }
  if(config?.gpsOnly&&exit){
   for(const [i,c] of item.commands.entries()){
    if(c.skinKey===config.exit||c.keyword===config.exit)
     screen.querySelector('#id-detailscreen-items-'+i)?.setAttribute('data-skin-exit','');
   }
  }
  fleet.render(screen,item);
  const tile=config?.tiles.find(t=>t.detail&&t.detail===item.name);
  if(tile){
   screen.classList.add('skin-tracker');
   if(config.gpsOnly&&['bear','pursuit','roundup','orbit'].includes(tile.icon)){
    window.skinTrails.card(screen,tile);
    if(tile.icon==='orbit')screen.querySelector('.skin-cover').replaceChildren(artwork(tile));
    for(const [i,c] of item.commands.entries()){
     if(['Begin','Play','Resume','Shutter'].includes(c.skinKey))
      screen.querySelector('#id-detailscreen-items-'+i)?.setAttribute('data-tracker-primary','');
    }
    return;
   }
   if(!screen.querySelector('.skin-art')){
    const art=artwork(tile);
    art.className='skin-art';screen.querySelector('.wig-image-container').prepend(art);
   }
  }
 }
 function message(screen,video){
  if(config?.tiles.some(t=>t.icon==='roundup'))window.roundup.result(screen);
  const match=typeof video==='string'&&/^https:\/\/www\.youtube\.com\/shorts\/([\w-]{11})$/.exec(video);
  if(!match||!screen)return;
  const auto=playShort&&Date.now()-playShort<30000;playShort=false;
  const body=screen.querySelector('.wig-message-body');
  const start=()=>{
   if(!navigator.onLine){body.replaceChildren(el('p','wig-text','Video needs an internet connection. You can keep playing offline.'));return}
   const frame=el('iframe','skin-film');
   frame.title='YouTube Short';
   frame.allow='autoplay; encrypted-media; fullscreen; picture-in-picture';
   frame.allowFullscreen=true;
   frame.referrerPolicy='strict-origin-when-cross-origin';
   frame.src='https://www.youtube.com/embed/'+match[1]+'?playsinline=1&autoplay=1&mute=0&rel=0';
   body.replaceChildren(frame);
   screen.classList.add('skin-cinema');
  };
  if(auto)start();else body.append(btn('skin-opt','Play video',start));
 }
 return {detail,catalog,reset,message,showHub,selectFile,openMenu,compassPermission:()=>orientation,stopCompass:()=>{orientation=null}};
})();
