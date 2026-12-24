const {test}=require('@playwright/test');
const path=require('node:path');
test('custom menu colors and pins follow visible, unambiguous markers',async ({page})=>exercise(page,path.join(__dirname,'../engine/js')));

async function exercise(page,root) {
  await page.setContent('<main></main><div id="player"></div><div id="zone"></div>');
  for (const file of ['skin-menu','skin-display']) await page.addScriptTag({path:root+'/'+file+'.js'});
  await page.evaluate(async () => {
    const el=document.querySelector('main'),player=document.querySelector('#player'),zone=document.querySelector('#zone');
    const frame=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    const check=(v,label)=>{if(!v)throw Error(label)};
    const paint={v:1,mode:'gradient',from:'098765',to:'fcddaa',ink:'222222',tint:'000000',angle:132,x:40,y:60,opacity:35};
    const spec={v:1,brand:'Test',title:'Test',home:'Items',exit:'Back',theme:'paper',accent:'ffdd55',motion:'none',layout:'grid',
      tiles:[{icon:0,label:'Read',options:[['Read','Read']]}],links:[],mapPins:{player:0,zones:[{name:'Bay',icon:1}]}};
    const apply=menuPaint=>skinDisplay.paint(el,{...spec,menuPaint},[1,2],(_,fn)=>fn('https://example.org/not-local'));
    apply({...paint,from:'url(https://example.org)'});
    apply({...paint,mode:'photo',slot:2});
    apply({...paint,mode:'photo',slot:0});
    check(!el.dataset.customMenu,'invalid or missing artwork must keep the theme');
    apply(paint);
    check(el.style.getPropertyValue('--surface').includes('132deg'),'valid gradient');
    const events={},on=(key,fn)=>events[key]=fn,marker=node=>({getElement:()=>node});
    const url=URL.createObjectURL(new Blob(['<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"/>'],{type:'image/svg+xml'}));
    const repaint=skinDisplay.bind(marker(player),new Map([[3,marker(zone)]]),{on,getImage:(id,cb)=>cb(url)},{on});
    const hub={idx:7,skinMenu:{json:JSON.stringify(spec),art:[1,2]},commands:['Read','Back'].map(skinKey=>({skinKey}))};
    const refresh=async (zones,inven=[hub])=>{events['evt-wig-refresh-objects']({inven,zones});await frame();await frame()};
    const bay={name:'Bay',idx:3};
    await refresh([bay]);
    check(zone.querySelector('img')?.dataset.media==='2'&&player.querySelector('img')?.dataset.media==='1','bindings');
    zone.replaceChildren();repaint();await frame();
    check(zone.children.length===1,'selection redraw');
    await refresh([bay,{...bay,idx:4}]);
    check(zone.children.length===0,'ambiguous zone names must be skipped');
    await refresh([bay],[]);
    check(!player.children.length,'unskinned cartridge');
    await refresh([bay]);events['evt-map-reset']();await frame();
    check(!document.querySelector('[data-skin-pin]'),'reset removes artwork');
    URL.revokeObjectURL(url);
  });
}
