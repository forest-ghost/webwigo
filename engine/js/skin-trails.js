// Dress Explorer's existing Leaflet markers. Only the cartridge can move or score a target.
window.skinTrails=(()=>{
 let L,map,player,markers,paint,kind,info,readout,trail=[],previous,fitted=false,frame;
 let symbols,priorZoom,priorMax,settings;
 const art={};
 function attach(lib,view,location,pins,repaint){
  L=lib;map=view;player=location;markers=pins;paint=repaint;
  readout=L.DomUtil.create('div','skin-field-status',map.getContainer());
  readout.hidden=true;
  settings=L.DomUtil.create('button','skin-bear-settings',map.getContainer());
  settings.type='button';settings.hidden=true;
  settings.textContent='Settings';settings.setAttribute('aria-label','Bear Hunt settings');
  L.DomEvent.disableClickPropagation(settings);
  player.on('move',refresh);
 }
 function reset(){
  if(!map)return;
  previous=null;
  for(const foot of trail)foot.remove();
  trail=[];fitted=false;readout.hidden=true;settings.hidden=true;
  if(priorMax!==undefined){map.setMaxZoom(priorMax);priorMax=undefined}
  if(priorZoom!==undefined){
   map.setView(player.getLatLng(),priorZoom,{animate:false});
   priorZoom=undefined;
  }
  map.getContainer().removeAttribute('data-tracking');
 }
 function load(){
  if(!symbols)symbols=import('../recipes/experimental/bear/icons.mjs').then(({icon})=>{
   art.bear=icon('bear');art.paw=icon('paw');
   if(kind==='bear'){for(const id of markers.keys())paint(id);refresh()}
  }).catch(()=>{symbols=null});
  if(typeof trailThemes!=='undefined'&&!art.gold){
   art.gold=trailThemes.acorn.icon(true);
   art.acorn=trailThemes.acorn.icon(false);
  }
 }
 function update(tile,item,openDetail){
  const next=['bear','pursuit','roundup','orbit'].includes(tile?.icon)?tile.icon:null;
  if(!next&&!kind)return;
  info={label:tile?.label,score:item?.skinScore};
  if(settings)settings.onclick=next==='bear'&&item&&openDetail?()=>openDetail(item.idx):null;
  if(next!==kind){
   reset();kind=next;
   if(kind)load();
   if(markers)for(const id of markers.keys())paint(id);
  }
  refresh();
 }
 function style(name){
  if(kind==='orbit'&&/^Orbit scout [123]$/.test(name))return 'orbit:'+name.slice(-1);
  if(kind==='roundup'&&window.roundup.index(name)>=0)return 'wild:'+window.roundup.index(name);
  if(kind==='bear'&&name==='Roaming bear'&&art.bear)return 'bear';
  if(kind==='pursuit'&&art.acorn&&typeof name==='string'){
   if(name.endsWith(' - Gold +40'))return 'gold';
   if(name.endsWith(' - Beacon +20'))return 'acorn';
  }
  return '';
 }
 function icon(type,selected){
  if(type.startsWith('orbit:'))return L.divIcon({className:'skin-pin skin-scout',iconSize:[44,44],iconAnchor:[22,22],html:window.orbitGuard.alien(+type.slice(-1))});
  if(type.startsWith('wild:'))return L.divIcon({className:'skin-pin skin-wild',iconSize:[40,40],iconAnchor:[20,20],html:window.roundup.art(Number(type.slice(5)))});
  const size=selected?52:44;
  return L.divIcon({className:'skin-pin skin-'+type+(selected?' is-selected':''),iconSize:[size,size],
   iconAnchor:[size/2,size/2],html:art[type]});
 }
 function refresh(){
  if(kind&&map&&!frame)frame=requestAnimationFrame(render);
 }
 function render(){
  frame=null;
  if(!kind)return;
  const targets=[...markers.values()].filter(m=>style(m.options.title));
  if(!targets.length){reset();window.orbitGuard.detach();return}
  const points=targets.map(pin=>pin.getLatLng()),here=player.getLatLng();
  const container=map.getContainer();
  container.dataset.tracking=kind;
  if(!fitted&&here&&map.getSize().x&&map.getSize().y){
   priorZoom=map.getZoom();
   const bounds=L.latLngBounds([here,...points]);
   if(kind==='pursuit')bounds.extend(here.toBounds(72));
   if(kind==='orbit'){
    priorMax=map.getMaxZoom();
    map.setMaxZoom(20);
    bounds.extend(here.toBounds(76));
    map.fitBounds(bounds,{paddingTopLeft:[24,Math.min(210,Math.max(52,map.getSize().y-370))],paddingBottomRight:[32,map.getSize().y<585?180:120],maxZoom:20,animate:false});
   }else if(kind==='roundup'){
    priorMax=map.getMaxZoom();
    map.setMaxZoom(20);
    bounds.extend(here.toBounds(62));
    map.fitBounds(bounds,{paddingTopLeft:[30,90],paddingBottomRight:[52,Math.min(280,map.getSize().y*.39)],maxZoom:20,animate:false});
   }else map.fitBounds(bounds,{paddingTopLeft:[42,114],paddingBottomRight:[88,Math.min(230,map.getSize().y*.31)],maxZoom:18,animate:false});
   fitted=true;
  }
  if(kind==='roundup'){
   readout.hidden=true;settings.hidden=true;
   window.roundup.render(map,here,targets);
   return;
  }
  if(kind==='orbit'){
   readout.hidden=true;settings.hidden=true;
   window.orbitGuard.render(map,here,targets,L);
   return;
  }
  if(kind==='bear'){
   const now=points[0];
   if(previous&&previous.distanceTo(now)>=9){
    const foot=L.marker(previous,{keyboard:false,interactive:false,zIndexOffset:-90,
     icon:L.divIcon({className:'skin-paw',iconSize:[14,14],html:art.paw})}).addTo(map);
    const a=map.project(previous),b=map.project(now);
    foot.getElement().querySelector('svg').style.transform='rotate('+Math.atan2(b.x-a.x,a.y-b.y)+'rad)';
    trail.push(foot);
    if(trail.length>7)trail.shift().remove();
    trail.forEach((m,i)=>m.setOpacity(.16+.1*i));
    previous=now;
   }
   previous??=now;
   const a=map.project(here),b=map.project(now);
   const dir=['N','NE','E','SE','S','SW','W','NW'][(Math.round(Math.atan2(b.x-a.x,a.y-b.y)*4/Math.PI)+8)%8];
   readout.textContent=info.label+'   ·   '+Math.round(here.distanceTo(now))+' m   '+dir;
  }else{
   const score=info.score;
   readout.textContent=score?.unit==='points'
    ? info.label+'   ·   '+score.points+' / '+score.goal+'   ·   '+Math.floor(score.seconds/60)+':'+String(score.seconds%60).padStart(2,'0')
    : info.label;
  }
  settings.hidden=kind!=='bear'||!settings.onclick;
  readout.hidden=false;
 }
 function card(screen,tile){
  screen.dataset.tracker=tile.icon;
  const box=screen.querySelector('.wig-image-container');
  if(tile.icon==='roundup')window.roundup.cover(box,screen.querySelector('#id-detailscreen-desc').textContent.trim());
  else if(!box.querySelector('.skin-cover')){
   const cover=document.createElement('div');
   cover.className='skin-cover';cover.setAttribute('aria-hidden','true');
   if(tile.icon==='pursuit'&&art.acorn)cover.innerHTML=art.acorn+'<img src="images/wigo-chef.png" alt="">'+art.gold;
   box.prepend(cover);
  }
  screen.querySelector('#id-detailscreen-name').textContent=tile.label;
  const desc=screen.querySelector('#id-detailscreen-desc');
  const radius=desc.textContent.match(/^(\d+) m radius\s+Start in a clear field/);
  if(tile.icon==='bear'&&radius){
   desc.textContent='Search within '+radius[1]+' m of your start. Walk within 15 m of the bear to spot it. Stay on clear, accessible ground.';
  }
  if(tile.icon==='pursuit'&&desc.textContent.includes('Stand in the center of a clear open field')){
   desc.textContent='Start in a clear field with 25 m on all sides. Walk within 8 m of an acorn to score. Gold is worth double. Reach 100 points in 150 seconds. Skip unsafe spots.';
  }
 }
 return {attach,update,refresh,style,icon,card};
})();
