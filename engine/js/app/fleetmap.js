// Match the visible inventory chart to its field. No hidden ship data or
// additional actions are exposed by this overlay.
define(["leaflet"], function(L) {
  return function createFleetMap(map, beforeFit) {
    const normalZoom=map.getMaxZoom();
    const doc=document,root=doc.documentElement;
    const toggle=doc.createElement("button");
    toggle.type="button";
    toggle.className="fleet-map-toggle";
    toggle.setAttribute("role","switch");
    toggle.textContent="Map grid";
    let field,layer,board,fitTimer,enabled=true;
    // Size the visible ring to the squares as the map zooms. The underlying
    // drag handle keeps its full touch area even on a small phone.
    const sizing=new ResizeObserver(([entry])=>{
      if(layer&&entry.contentRect.width)root.style.setProperty("--fleet-ring",entry.contentRect.width/12+"px");
    });

    function shape(tag,attrs,parent){
      const node=doc.createElementNS("http://www.w3.org/2000/svg",tag);
      for(const [name,value] of Object.entries(attrs))node.setAttribute(name,value);
      parent?.append(node);
      return node;
    }
    // Ten SVG units per 27-foot cell. Match the north-up conversion in
    // fleet-game.mjs rather than estimating the spacing from screen pixels.
    function makeGrid(center){
      const svg=shape("svg",{viewBox:"-52 -52 104 104","aria-hidden":"true"});
      const marks=[];
      for(let n=0;n<9;n++){
        const at=(n-4)*10;
        for(const [x,y,value] of [[at,-48,n+1],[-48,at,"ABCDEFGHI"[n]]]){
          shape("text",{x,y:y+1.25},svg).textContent=value;
        }
      }
      for(let i=0;i<81;i++){
        const x=(i%9-4)*10,y=(Math.floor(i/9)-4)*10;
        if(Math.hypot(x,y)*2.7>125)continue;
        const cell=shape("g",{transform:"translate("+x+" "+y+")","data-square":"ABCDEFGHI"[Math.floor(i/9)]+(i%9+1)},svg);
        shape("rect",{x:-4.78,y:-4.78,width:9.56,height:9.56,rx:1},cell);
        const mark=shape("path",{},cell);
        marks.push({cell,mark,i});
      }
      const span=5.2*27/365221.43,lon=span/Math.cos(center.lat*Math.PI/180);
      const bounds=L.latLngBounds([center.lat-span,center.lng-lon],[center.lat+span,center.lng+lon]);
      const overlay=L.svgOverlay(svg,bounds,{interactive:false,className:"fleet-map"});
      sizing.disconnect();
      sizing.observe(svg);
      return {overlay,marks};
    }
    function fit(){
      if(!field?.center||!enabled||!layer)return;
      map.setMaxZoom(20); beforeFit();
      if(map.viewport){
        map.viewport.field("fleet",()=>layer?.overlay.getBounds(),20,true);
        return;
      }
      const frame=map.getContainer().getBoundingClientRect();
      const panel=doc.getElementById("emulator-panel").getBoundingClientRect();
      const sheet=panel.width>=frame.width-4;
      const report=board?.parentElement;
      const top=report&&getComputedStyle(report).position==="fixed"?report.getBoundingClientRect().top:panel.top;
      const bottom=sheet?Math.max(0,frame.bottom-Math.min(top,panel.top)):0;
      const right=!sheet&&panel.right>frame.right-40?panel.width:0;
      if(frame.height-bottom<110||frame.width-right<200)return;
      // Fit once per field, including the row labels and map controls. Never
      // chase the pin or undo the player's pan/zoom when a shot arrives.
      const snap=map.options.zoomSnap;
      try{
        map.options.zoomSnap=.1;
        map.fitBounds(layer.overlay.getBounds(),{paddingTopLeft:[6,sheet?10:62],
          paddingBottomRight:[right+62,bottom+22],maxZoom:20,animate:false});
      }finally{map.options.zoomSnap=snap;}
    }
    function display(){
      clearTimeout(fitTimer);
      root.toggleAttribute("data-fleet-map",enabled&&!!layer);
      toggle.setAttribute("aria-checked",String(enabled));
      help();
      field?.polygon.getElement()?.classList.toggle("fleet-boundary",enabled&&!!layer);
      if(!layer)return;
      if(!enabled){map.viewport?.field("fleet",null);layer.overlay.remove();return;}
      layer.overlay.addTo(map);
      // Allow the player's opening animation and first sheet resize to settle.
      fitTimer=setTimeout(fit,420);
    }
    toggle.onclick=()=>{enabled=!enabled;display();};
    function help(){
      const hint=board?.parentElement.querySelector(".fleet-hint");
      if(!hint||!board.querySelector(".fleet-here")||!board.closest(".fleet-active")?.querySelector(".fleet-fire"))return;
      hint.dataset.original??=hint.textContent;
      hint.textContent=enabled?"Walk to aim the green ring. Tap a shell to fire.":hint.dataset.original;
    }
    function refresh(){
      const sea=doc.querySelector("#id-emul .fleet-active:not(.fleet-quick) .fleet-sea");
      if(!field?.center||!sea||board===sea)return;
      const cells=sea.querySelectorAll(".fleet-cell");
      if(cells.length!==81)return;
      board=sea;
      const first=!layer;
      layer??=makeGrid(field.center);
      for(const {cell,mark,i} of layer.marks){
        const source=cells[i],value=source.dataset.mark;
        if(cell.dataset.mark!==value){
          cell.dataset.mark=value;
          // Same symbols as the visible chart. Empty squares reveal nothing.
          mark.setAttribute("d",value==="o"?"M-1.45 0a1.45 1.45 0 1 0 2.9 0a1.45 1.45 0 1 0 -2.9 0":
            value==="X"?"M-2.35-2.35 2.35 2.35M-2.35 2.35 2.35-2.35":
            value==="S"?"M0-3.1 3.1 0 0 3.1-3.1 0Z":
            value==="?"?"M-1.6-1.4a1.6 1.6 0 1 1 2.3 1.5Q0 .5 0 1M0 2.6v.1":"");
        }
        cell.classList.toggle("fleet-position",source.classList.contains("fleet-here"));
      }
      const tally=sea.parentElement.querySelector(".fleet-summary b");
      if(root.hasAttribute("data-live-skin")){
        enabled=true;
        toggle.remove();
        if(tally){
          tally.textContent=tally.textContent.replace(/\s*\/\s*/,"/");
          tally.setAttribute("role","status");
        }
      }else tally?.after(toggle);
      if(first)display();else help();
    }
    function inserted(zone,polygon){
      if(!zone.visible || zone.points?.length!==48 || !zone.center){
        removed(zone);
        return;
      }
      const center=L.latLng(zone.center);
      if(field?.id===zone.idx && field.center.equals(center))return;
      // A walking field is a circle of radius 125 feet, centered on its zone.
      const points=polygon.getLatLngs()[0];
      if(points.length!==48 || points.some(p=>Math.abs(p.distanceTo(center)-38.1)>1)){
        removed(zone);
        return;
      }
      reset();
      field={polygon,center,id:zone.idx};
      refresh();
    }
    function reset(){
      map.viewport?.field("fleet",null);
      clearTimeout(fitTimer);
      sizing.disconnect();
      root.style.removeProperty("--fleet-ring");
      layer?.overlay.remove();
      if(layer)map.setMaxZoom(normalZoom);
      field?.polygon.getElement()?.classList.remove("fleet-boundary");
      layer=board=field=null;
      toggle.remove();
      root.removeAttribute("data-fleet-map");
    }
    function removed(zone){if(field&&zone.idx===field.id)reset();}
    doc.addEventListener("webwigo-field-ready",refresh);
    return {inserted,removed,reset};
  };
});
