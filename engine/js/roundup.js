// Read-only view of Lua's clock and album. Photos always use the cartridge command path.
window.roundup=(()=>{
 const sets={'Zoo Animals':['Lion','Elephant','Giraffe','Panda','Tiger','Zebra'],Dinosaurs:['T. rex','Triceratops','Brachiosaurus','Stegosaurus','Raptor','Ankylosaurus']};
 const known=Object.values(sets).flat();
 const nameOf=title=>typeof title==='string'&&title.endsWith(' - Photo zone')?title.slice(0,-13):'';
 const index=title=>known.indexOf(nameOf(title));
 const symbols=known.map(wildArt);
 const art=i=>symbols[i];
 let data,panel,target='',pending=false,range,chosen,display='';
 const get=sel=>panel.querySelector(sel);
 const fmt=n=>Math.floor(n/60)+':'+String(n%60).padStart(2,'0');
 const icon='<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 6h4l2-3h4l2 3h4q2 0 2 2v10q0 2-2 2H4q-2 0-2-2V8q0-2 2-2Z"/><circle cx="12" cy="13" r="4"/></svg>';
 function create(container){
  panel=document.createElement('section');
  panel.className='wild-view';
  panel.setAttribute('aria-label','Field camera');
  panel.innerHTML='<div class="wild-top"><strong class="wild-count"></strong><div class="wild-album" aria-hidden="true"></div><time></time></div><div class="wild-lens"><div class="wild-face"></div><div class="wild-subject"><strong></strong><span></span></div><button class="wild-auto" type="button" aria-label="Track nearest animal">Auto</button></div><button type="button" class="wild-shot">'+icon+'Take a pic</button>';
  for(const e of ['mousedown','dblclick','pointerdown','touchstart','click','wheel'])panel.addEventListener(e,evt=>evt.stopPropagation());
  get('.wild-shot').onclick=shoot;
  get('.wild-auto').onclick=()=>{target='';draw()};
  container.append(panel);
 }
 function clear(){
  data=null;target='';display='';range=null;chosen=null;pending=false;
  panel?.remove();panel=null;
 }
 function update(tile,item,invoke,gps){
  if(tile?.feature!=='roundup-v1'||!item)return clear();
  const m=/^(Zoo Animals|Dinosaurs) \| ([0-6]) \/ ([1-6]) photos \| (\d{1,3})s left\s*([\w. ]+?) - (\d+) m/.exec(item.description||'');
  const cmd=key=>item.commands.find(c=>c.skinKey===key&&c.enabled);
  if(!m||!sets[m[1]].includes(m[5])||cmd('Play')||cmd('Resume'))return clear();
  const prior=data?.score;
  const stats=item.skinScore;
  if(!stats || stats.unit!=='photos' || stats.points!==+m[2] || stats.goal!==+m[3] || stats.seconds!==+m[4])return clear();
  data={set:sets[m[1]],score:stats.points,goal:stats.goal,left:stats.seconds,next:m[5],metres:+m[6],album:(item.description.split('Album: ')[1]||'').split(', '),item,invoke,gps,aim:cmd('Aim'),snap:cmd('Shutter')};
  if(prior!==undefined&&data.score>prior){
   target='';
   if(panel&&!matchMedia('(prefers-reduced-motion:reduce)').matches)get('.wild-lens').animate([{filter:'brightness(2.7)'},{filter:'brightness(1)'}],{duration:460});
  }
  if(panel)draw();
 }
 function select(title){
  const value=nameOf(title);
  if(!data||!data.set.includes(value))return false;
  target=target===value?'':value;draw();return true;
 }
 function draw(){
  if(!data||!panel)return;
  const {next,album,set,score,goal,left,metres,aim,snap,gps}=data;
  const subject=target||next;
  const current=aim?.targets?.find(t=>t.name===subject);
  const gap=subject===next?metres:range?.get(subject);
  chosen=current?{command:aim,idx:current.idx}:subject===next&&snap?{command:snap,idx:-1}:null;
  const ready=!!chosen&&gps()&&left>0;
  const signature=[subject,score,set[0]].join('/');
  if(display!==signature){
   display=signature;
   get('.wild-face').innerHTML=wildArt(subject);
   get('.wild-subject strong').textContent=subject;
   get('.wild-album').innerHTML=set.map(k=>'<span class="'+(album.includes(k)?'collected':'')+'">'+wildArt(k)+'</span>').join('');
  }
  get('.wild-auto').hidden=!target;
  get('.wild-count').textContent=score+' / '+goal;
  get('.wild-count').setAttribute('aria-label',score+' of '+goal+' photos');
  get('time').textContent=fmt(left);
  get('time').classList.toggle('urgent',left<=15);
  get('.wild-subject span').textContent=!gps()?'Waiting for GPS':(gap==null?'':gap+' m · ')+(ready?'In range':'Get within 10 m');
  get('.wild-shot').disabled=pending||!ready;
  panel.classList.toggle('can-shoot',ready);
 }
 async function shoot(){
  if(!chosen||!data||pending||!data.gps())return;
  const {command,idx}=chosen;
  pending=true;draw();
  try{await data.invoke(data.item.idx,command.idx,idx)}
  catch{if(panel)get('.wild-subject span').textContent='Try again'}
  finally{pending=false;draw()}
 }
 function render(map,player,markers){
  if(!data)return;
  if(!panel)create(map.getContainer());
  range=new Map();
  for(const pin of markers){
   const name=nameOf(pin.options.title);
   range.set(name,Math.ceil(player.distanceTo(pin.getLatLng())));
   pin.getElement()?.classList.toggle('wild-focus',name===(target||data.next));
  }
  draw();
 }
 function cover(box,text){
  const set=sets[text.startsWith('Dinosaurs')?'Dinosaurs':'Zoo Animals'];
  let band=box.querySelector('.skin-cover');
  if(!band){band=document.createElement('div');band.className='skin-cover';box.prepend(band)}
  const caught=set.filter(n=>text.split('Album: ')[1]?.includes(n));
  band.innerHTML=(caught.length?caught:set.slice(0,3)).map(wildArt).join('');
  band.classList.toggle('wild-many',caught.length>3);
 }
 function result(screen){
  const body=screen?.querySelector('.wig-message-body');
  const text=body?.querySelector('.wig-text')?.textContent.trim()||'';
  const m=/^(Zoo Animals|Dinosaurs) \| ([0-6]) \/ ([1-6]) photos \| (\d{1,3})s left\s*(Time is up!|Album complete!)/.exec(text);
  if(!m)return;
  const page=document.createElement('div');
  page.className='wild-result';
  const heading=document.createElement('strong'),score=document.createElement('span');
  heading.textContent=m[5];
  score.textContent=m[1]+' · '+m[2]+' / '+m[3]+' photos · '+fmt(+m[4])+' left';
  const album=document.createElement('div');
  for(const name of sets[m[1]]){
   const entry=document.createElement('div');
   entry.innerHTML=wildArt(name);
   const captured=text.split('Album: ')[1]?.includes(name);
   entry.className=captured?'caught':'missing';
   entry.append(captured?name:'—');album.append(entry);
  }
  page.append(heading,score,album);body.replaceChildren(page);
 }
 return {art,index,render,select,cover,result,update,clear};
})();
