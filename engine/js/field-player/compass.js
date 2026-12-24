"use strict";

// A north-up bearing to the target, sampled when the player checks position.
// The same artwork is used in setup, the simulator and the optional player UI.
const compassTool=(()=>{
 const names=["North","Northeast","East","Southeast","South","Southwest","West","Northwest"];
 const modes={cardinal:"Cardinal",eight:"8 points",degrees:"Degrees"};
 const standard="eight";
 function bearing(lat,lon,targetLat,targetLon){
   const rad=Math.PI/180,a=lat*rad,b=targetLat*rad,d=(targetLon-lon)*rad;
   const east=Math.sin(d)*Math.cos(b);
   const north=Math.cos(a)*Math.sin(b)-Math.sin(a)*Math.cos(b)*Math.cos(d);
   return (Math.atan2(east,north)/rad+360)%360;
 }
 function reading(mode,angle){
   if(mode==="degrees")return Math.round(angle)%360+"°";
   const step=mode==="cardinal"?2:1;
   return names[Math.round(angle/(45*step))*step%8];
 }
 function point(dial,label){
   const index=names.indexOf(label);
   const degrees=index>=0?index*45:/^\d{1,3}°$/.test(label)?Number(label.slice(0,-1)):null;
   const needle=dial.querySelector(".compass-needle");
   needle.style.display=degrees===null?"none":"";
   if(degrees!==null)needle.setAttribute("transform","rotate("+degrees+")");
 }
 function face(mode,label,doc=document){
   const dial=doc.createElementNS("http://www.w3.org/2000/svg","svg");
   dial.setAttribute("viewBox","-104 -104 208 208");
   dial.setAttribute("class","compass-face");
   dial.setAttribute("aria-hidden","true");
   const precise=mode==="degrees",simple=mode==="cardinal";
   const rim=precise?"#15314a":simple?"#145855":"#133f51";
   const paper=precise?"#0f293d":"#fff4d8",ink=precise?"#fff1d4":"#123949";
   let marks="";
   const step=precise?5:simple?90:15;
   for(let angle=0;angle<360;angle+=step){
     const major=angle%(precise?30:45)===0;
     marks+='<path transform="rotate('+angle+')" d="M0 -82v'+(major?8:4)+'" stroke="'+ink+'" stroke-width="'+(major?2.2:1)+'"/>';
   }
   const labels=precise?["N","30","60","E","120","150","S","210","240","W","300","330"]:
     simple?["N","E","S","W"]:["N","NE","E","SE","S","SW","W","NW"];
   for(const [i,text] of labels.entries()){
     const a=i*2*Math.PI/labels.length,r=simple?59:63;
     const x=r*Math.sin(a),y=-r*Math.cos(a);
     const size=precise?(text.length===1?14:10):simple?23:i%2?12:18;
     marks+='<text x="'+x+'" y="'+(y+size*.35)+'" font-size="'+size+'" fill="'+(i?ink:precise?"#ffb35b":"#be3e1c")+'">'+text+'</text>';
   }
   let rose="";
   for(let i=0;i<(simple?4:8);i++){
     const length=simple?39:i%2?34:47;
     rose+='<path transform="rotate('+i*(simple?90:45)+')" d="M-8 0 0 -'+length+' 8 0Z"/>';
   }
   // All SVG markup comes from the fixed face designs. Never parse the
   // cartridge description as markup or as a CSS transform.
   dial.innerHTML=`<circle r="101" fill="#0b242d"/><circle r="98" fill="${rim}" stroke="#447078" stroke-width="2"/>
     <circle r="89" fill="${paper}" stroke="#cd9149" stroke-width="6"/>
     <circle r="91" fill="none" stroke="#ffe4a1" stroke-width="2"/>
     <circle r="85" fill="none" stroke="#74502b" stroke-width="1.5"/>
     <g font-family="Segoe UI, sans-serif" font-weight="700" text-anchor="middle">${marks}</g>
     <circle r="45" stroke="${ink}" fill="none" opacity=".2"/>
     <g fill="${ink}" opacity=".14">${rose}</g>
     <g class="compass-needle">
       <path d="M-9 1 0 44 9 1Z" fill="${precise?"#c3d9df":"#205465"}"/>
       <path d="M-10 2 0 -52 10 2Z" fill="#e34723"/>
       <path d="M0 -52 10 2H0Z" fill="#ff8937"/>
     </g>
     <circle r="9" fill="#805129" stroke="#ffda8a" stroke-width="2"/><circle r="5.5" fill="#e7aa54"/>
     <circle cy="-2" cx="-1" r="2.5" fill="#ffe9aa"/>`;
   point(dial,label);
   return dial;
 }
 function picker(form,current=standard){
   const group=node("fieldset",undefined,"compass-picker");
   const grid=node("div");
   group.append(node("legend","Compass display"),grid);
   for(const [key,name] of Object.entries(modes)){
     const label=node("label"),input=node("input");
     input.type="radio";input.name="compass";input.value=key;input.checked=key===current;
     input.setAttribute("aria-label",name);
     const sample=reading(key,38);
     label.append(input,face(key,sample),node("strong",name),node("span",sample));
     grid.append(label);
   }
   group.append(node("p","Sample readings for the same target. North stays up. Players get a new direction each time they check, with no distance shown."));
   form.append(group);
   return ()=>group.querySelector(":checked").value;
 }
 return {standard,modes,bearing,reading,face,point,picker};
})();
