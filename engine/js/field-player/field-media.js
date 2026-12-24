"use strict";
// An experimental private PNG chunk keeps the still poster and the standard
// MessageBox/Continue flow available even when the host has no video controls.
// See wherigo-engine/docs/FIELD-MEDIA.md. Never interpret media as HTML or Lua.
globalThis.WherigoFieldMedia ??= (()=>{
 const limit=2*1024*1024, maximum=limit+256*1024;
 const types=[null,"video/mp4","video/webm","link","reverse","temperature","cardinal","eight","degrees"];
 const png=[137,80,78,71,13,10,26,10];
 const table=Uint32Array.from({length:256},(_,n)=>{
   for(let i=0;i<8;i++)n=n&1?(n>>>1)^0xedb88320:n>>>1;
   return n;
 });
 function crc(bytes){
   let v=0xffffffff;
   for(const b of bytes)v=table[(v^b)&255]^(v>>>8);
   return (~v)>>>0;
 }
 function encode(bytes){
   let s="";
   for(let i=0;i<bytes.length;i+=32768)s+=String.fromCharCode(...bytes.subarray(i,i+32768));
   return btoa(s);
 }
 function decode(base64){
   if(typeof base64!=="string"||base64.length>Math.ceil(maximum/3)*4)throw Error("Invalid video poster.");
   const s=atob(base64),out=new Uint8Array(s.length);
   for(let i=0;i<s.length;i++)out[i]=s.charCodeAt(i);
   return out;
 }
 function link(value){
   if(typeof value!=="string"||value.length>2048||!/^https:\/\//i.test(value)||/[\x00-\x20\\]/.test(value))return;
   try{
     const url=new URL(value);
     if(!url.username&&!url.password&&url.href.length<=2048)return url;
   }catch{}
 }
 function videoType(bytes){
   if(bytes.length<16)return;
   if(String.fromCharCode(...bytes.subarray(4,8))==="ftyp")return types[1];
   if(bytes[0]===26&&bytes[1]===69&&bytes[2]===223&&bytes[3]===163&&
     new TextDecoder().decode(bytes.subarray(0,256)).includes("webm"))return types[2];
 }
 function unpack(bytes){
   if(bytes.length<63||bytes.length>maximum||!png.every((b,i)=>bytes[i]===b))return;
   const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
   if(view.getUint32(8)!==13||view.getUint32(12)!==0x49484452||view.getUint32(37)!==0x77725650)return;
   const len=view.getUint32(33),end=41+len;
   if(len<2||len>limit+2||end+16>bytes.length||bytes[41]!==1||crc(bytes.subarray(37,end))!==view.getUint32(end))return;
   const type=types[bytes[42]],data=bytes.subarray(43,end);
   if(!type)return;
   if(type==="link"){
     const url=data.length<=2048&&data.every(b=>b>=33&&b<=126)&&link(new TextDecoder().decode(data));
     return url?{type,url}:undefined;
   }
   if(type.startsWith("video/"))return videoType(data)===type?{type,data}:undefined;
   if(!data.length)return {type};
 }
 function poster(canvas,type,data=new Uint8Array()){
   const still=decode(canvas.toDataURL("image/png").split(",")[1]);
   const bytes=new Uint8Array(still.length+14+data.length);
   const view=new DataView(bytes.buffer);
   bytes.set(still.subarray(0,33));
   view.setUint32(33,data.length+2);
   view.setUint32(37,0x77725650); // wrVP
   bytes[41]=1;bytes[42]=types.indexOf(type);
   bytes.set(data,43);
   const end=43+data.length;
   view.setUint32(end,crc(bytes.subarray(37,end)));
   bytes.set(still.subarray(33),end+4);
   if(!unpack(bytes))throw Error("Could not prepare the video poster.");
   return encode(bytes);
 }
 function video(attachment){
   const media=unpack(decode(attachment?.poster));
   if(!media?.url&&!media?.data)throw Error("Unsupported video. Choose a short MP4, WebM or HTTPS link.");
   return media;
 }
 function validate(rows){
   let total=0;
   for(const row of rows)for(const p of row){
     if(p.video===undefined)continue;
     if(p.kind!=="Story"||!p.text?.trim())throw Error("Add a text clue for each video.");
     total+=video(p.video).data?.length||0;
     if(total>limit)throw Error("Keep offline videos under 2 MiB total per adventure.");
   }
 }
 // Only label a direct video on a known host as YouTube. Keep timestamps
 // and the original share URL intact without contacting a preview service.
 function youtube(url){
   if(url?.protocol!=="https:"||url.port||url.username||url.password)return false;
   let id;
   if(url.hostname==="youtu.be")id=url.pathname.slice(1);
   else if(["youtube.com","www.youtube.com","m.youtube.com","music.youtube.com"].includes(url.hostname)){
     id=url.pathname==="/watch"?url.searchParams.get("v"):
       url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1];
   }
   return /^[\w-]{11}$/.test(id??"");
 }
 function fromLink(value,provider){
   const url=link(value.trim());
   if(!url)throw Error("Enter an HTTPS video link without sign-in details.");
   if(provider==="youtube"&&!youtube(url))throw Error("Paste a YouTube video or Shorts link from Share.");
   const canvas=document.createElement("canvas");
   canvas.width=320;canvas.height=180;
   const c=canvas.getContext("2d");
   c.fillStyle="#103252";c.fillRect(0,0,320,180);
   c.strokeStyle="#ffac55";c.lineWidth=5;
   c.strokeRect(126,45,68,50);
   for(const y of [55,85])for(let x=136;x<193;x+=14){
     c.beginPath();c.moveTo(x,y);c.lineTo(x+6,y);c.stroke();
   }
   c.fillStyle="#fff";c.textAlign="center";c.font="bold 18px sans-serif";
   c.fillText("Online video",160,125);
   // Classic players show a still. Avoid a play button that cannot work.
   c.fillStyle="#0a2037";c.fillRect(0,140,320,40);
   c.fillStyle="#fff";c.textAlign="center";c.font="bold 16px sans-serif";
   c.fillText("Read the clue below",160,165);
   return {poster:poster(canvas,"link",new TextEncoder().encode(url.href))};
 }
 function render(parent,media){
   const doc=parent.ownerDocument,wrap=doc.createElement("div");
   wrap.className="field-video";
   if(media.url){
     const a=doc.createElement("a");
     a.href=media.url.href;a.rel="noopener noreferrer";a.target="_blank";
     a.textContent=youtube(media.url)?"Watch on YouTube ↗":"Open video on "+media.url.host+" ↗";
     wrap.append(a);
   }else{
     const el=doc.createElement("video");
     el.setAttribute("aria-label","Video clue");
     el.playsInline=true;el.controls=true;el.preload="metadata";
     el.onerror=()=>{wrap.textContent="Video unavailable. Use the written clue below.";};
     el.src="data:"+media.type+";base64,"+encode(media.data);
     wrap.append(el);
   }
   parent.append(wrap);
   return wrap;
 }
 return {unpack,decode,poster,video,validate,render,youtube,fromLink,types,limit,maximum};
})();
