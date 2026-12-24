// Orbit Guard is a view of cartridge commands. Lua owns all shots and movement.
window.orbitGuard=(()=>{
 let state,panel,gun,beam,busy=false,queued,flash;
 const get=sel=>panel.querySelector(sel);
 const alien=i=>'<svg viewBox="0 0 48 48" aria-hidden="true" stroke="#062949" stroke-width="2.3" stroke-linejoin="round"><path d="M10 24Q7 7 24 5Q41 7 38 24" fill="#94eeff"/><path d="M14 23C5 6 43 6 34 23" fill="#b5f079"/><path d="M17 15q5 0 5 5-5 0-5-5m14 0q-5 0-5 5 5 0 5-5"/><ellipse cx="24" cy="28" rx="21" ry="8" fill="'+['','#ff913c','#ff699b','#9072ff'][i]+'"/><path d="M9 27h4m22 0h4" stroke="#fffeca" stroke-width="3"/><circle cx="24" cy="32" r="10" fill="#082344"/><text x="24" y="37" font-size="14" font-family="sans-serif" font-weight="bold" text-anchor="middle" stroke="none" fill="white">'+i+'</text></svg>';
 const turret='<svg aria-hidden="true" viewBox="0 0 80 80" stroke="#052845" stroke-width="3" stroke-linejoin="round"><circle cx="40" cy="40" r="21" fill="#fff7df"/><circle cx="40" cy="40" r="16" fill="#0d7185"/><g class="gun-angle"><path d="M33 34V6h14v28" fill="#79ffed"/><path d="M30 5h20v9H30zM26 26h28v15H26z" fill="#ff9e35"/><circle cx="40" cy="40" r="10" fill="#1ae2d6"/></g></svg>';
 function detach(){
  clearTimeout(flash);panel?.remove();gun?.remove();beam?.remove();
  panel=gun=beam=null;
 }
 function clear(){queued=null;state=null;detach()}
 function update(item,invoke,gps){
  const cmd=k=>item?.commands.find(c=>c.skinKey===k&&c.enabled&&!c.cmdwith);
  const m=/Angle (-?\d{1,2}) \| Shields ([1-3]) \| Shot (\d+) \| ([A-Za-z !]{1,24})/.exec(item?.description||'');
  const score=item?.skinScore;
  if(!cmd('Fire')||!m||Math.abs(+m[1])>60||+m[1]%20||score?.unit!=='points'||!score.seconds)return clear();
  const fired=state&&+m[3]>state.shots;
  state={cmd,item,invoke,gps,score,angle:+m[1],shields:+m[2],shots:+m[3],note:m[4]};
  if(panel){
   draw();
   if(fired&&beam){
    beam.setStyle({color:'#ff7424',weight:7,dashArray:null,opacity:1});
    clearTimeout(flash);flash=setTimeout(()=>beam?.setStyle(guide),240);
    if(!matchMedia('(prefers-reduced-motion:reduce)').matches)
     get('.guard-fire').animate([{filter:'brightness(1.9)'},{filter:'none'}],{duration:260});
   }
  }
 }
 const guide={color:'#07597c',weight:3,dashArray:'6 7',opacity:.92};
 async function run(key){
  const c=state?.cmd(key);
  if(!c||!state.gps())return;
  // The host can redraw before its command promise resolves. Preserve the next tap.
  if(busy){queued=key;return}
  busy=true;
  try{await state.invoke(state.item.idx,c.idx,-1)}
  finally{
   busy=false;
   const next=queued;queued=null;
   if(next)run(next);
  }
 }
 function select(title){
  if(!state||!/^Orbit scout [123]$/.test(title))return false;
  run('Aim'+title.slice(-1));return true;
 }
 function create(container){
  panel=document.createElement('section');panel.className='orbit-panel';
  panel.setAttribute('aria-label','Plasma cannon');
  panel.innerHTML='<div class="guard-stats"><span>Hits <b></b></span><span class="guard-shields"></span><time></time></div><div class="guard-aim"><button type="button" data-action="TurnLeft" aria-label="Turn left 20 degrees">‹</button><div>'+turret+'<strong></strong></div><button type="button" data-action="TurnRight" aria-label="Turn right 20 degrees">›</button><button class="guard-fire" type="button" data-action="Fire"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/><path d="M12 0v7m0 10v7M0 12h7m10 0h7"/></svg>Fire</button></div><output role="status"></output>';
  for(const e of ['mousedown','dblclick','pointerdown','touchstart','click','wheel'])panel.addEventListener(e,evt=>evt.stopPropagation());
  for(const button of panel.querySelectorAll('button'))button.onclick=()=>run(button.dataset.action);
  container.append(panel);
 }
 function draw(){
  const {score,angle,shields,note,gps,cmd}=state;
  get('b').textContent=score.points+' / '+score.goal;
  get('time').textContent=Math.floor(score.seconds/60)+':'+String(score.seconds%60).padStart(2,'0');
  get('.guard-shields').textContent='Shields '+'◆'.repeat(shields)+'◇'.repeat(3-shields);
  get('strong').textContent=(angle>0?'+':'')+angle+'°';
  get('output').textContent=gps()?note:'Waiting for GPS';
  panel.style.setProperty('--angle',angle+'deg');
  for(const button of panel.querySelectorAll('button'))button.disabled=!gps()||!cmd(button.dataset.action);
 }
 function render(map,here,targets,L){
  if(!state)return;
  if(!panel)create(map.getContainer());
  draw();
  if(!gun)gun=L.marker(here,{interactive:false,keyboard:false,zIndexOffset:900,icon:L.divIcon({className:'orbit-gun',iconSize:[80,80],iconAnchor:[40,40],html:turret})}).addTo(map);
  gun.setLatLng(here);
  const angle=state.angle*Math.PI/180;
  gun.getElement().style.setProperty('--angle',state.angle+'deg');
  const px=map.getSize().x*.45;
  const end=map.unproject(map.project(here).add([px*Math.sin(angle),-px*Math.cos(angle)]));
  if(!beam)beam=L.polyline([],{...guide,interactive:false}).addTo(map);
  beam.setLatLngs([here,end]);
  for(const pin of targets){
   const p=map.project(pin.getLatLng()).subtract(map.project(here));
   pin.getElement()?.classList.toggle('guard-lock',Math.abs(Math.atan2(p.x,-p.y)-angle)<.12);
  }
 }
 return {alien,select,render,clear,update,detach};
})();
