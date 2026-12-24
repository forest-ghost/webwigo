// Only bounded data and named player capabilities can cross the cartridge boundary.
function readSkin(item){
 const modes=['reverse','temperature','compass','fleet','bear','pursuit'];
 const valid=(s,n=60)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\x00-\x1f]/.test(s);
 const key=k=>valid(k,64)&&/^[a-zA-Z_][a-zA-Z_0-9]*$/.test(k)&&item.commands.filter(c=>c.skinKey===k&&!c.cmdwith).length===1;
 try{
  if(!item.skinMenu||typeof item.skinMenu.json!=="string"||item.skinMenu.json.length>8192)return;
  const spec=JSON.parse(item.skinMenu.json);
  if(spec?.v!==1||!valid(spec.brand)||!valid(spec.title,200)||!valid(spec.home,14)||!key(spec.exit)
    ||!['grid','list'].includes(spec.layout)||!['valley','night','paper'].includes(spec.theme)
    ||typeof spec.accent!=='string'||!/^[a-f0-9]{6}$/i.test(spec.accent)
    ||!['rise','fade','none'].includes(spec.motion)||!Array.isArray(spec.tiles)||!spec.tiles.length||spec.tiles.length>9
    ||spec.eyebrow!==undefined&&!valid(spec.eyebrow)||spec.logo!==undefined&&spec.logo!=='wordmark')return;
  if(spec.gpsOnly!==undefined&&typeof spec.gpsOnly!=='boolean')return;
  const sounds=spec.fleetSoundIds;
  if(sounds!==undefined&&(!Array.isArray(sounds)||sounds.length!==9||new Set(sounds).size!==9||
    !sounds.every(id=>Number.isInteger(id)&&id>0&&id<=65535)))return;
  for(const t of spec.tiles){
   if("practice" in t||"directPractice" in t)return;
   if(!valid(t.label)||t.caption!==undefined&&!valid(t.caption,100)||t.detail!==undefined&&!valid(t.detail)
    ||!(modes.includes(t.icon)||Number.isInteger(t.icon)&&t.icon>=0&&t.icon<=9)
    ||!Array.isArray(t.options)||t.options.length<1||t.options.length>5
    ||!t.options.every(o=>Array.isArray(o)&&o.length===2&&valid(o[0])&&key(o[1])&&o[1]!==spec.exit))return;
   if(t.start!==undefined&&!t.options.some(([,k])=>k===t.start))return;
  }
  if(!Array.isArray(spec.links)||spec.links.length>3||!spec.links.every(l=>valid(l.label)&&key(l.key)&&['info','score','video'].includes(l.kind)))return;
  return spec;
 }catch{return}
}
if(typeof module!=='undefined'&&module.exports)module.exports=readSkin;
