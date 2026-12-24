// Two local, playable skins for the shared practice field.
const trailThemes=(()=>{
 const svg=body=>'<svg viewBox="0 0 100 100" aria-hidden="true">'+body+'</svg>';
 const glint='<path d="M82 5Q82 15 92 16Q82 17 82 28Q80 17 70 16Q80 14 82 5M16 48Q16 55 23 56Q16 57 16 65Q15 57 8 56Q15 55 16 48" fill="#fff6a0" stroke="#ffc132" stroke-width="1.7"/>';
 const bug=gold=>svg(`
  <g transform="rotate(21 50 50)" stroke="#11344b" stroke-width="3.5">
   <path d="M45 26Q39 11 29 15M55 26Q61 11 71 15" fill="none" stroke-linecap="round"/>
   <path d="M33 55C22 83 50 103 67 80Q76 67 65 50" fill="${gold?'#ffbf14':'#b9fa67'}"/>
   <ellipse cx="50" cy="53" rx="18" ry="15" fill="#264059"/>
   <g class="wings" fill="${gold?'#ffea9a':'#cbfcff'}">
    <path d="M44 43C-4 12 -6 71 20 69Q35 68 44 43"/>
    <path d="M56 43C104 12 106 71 80 69Q65 68 56 43"/>
    <path d="M14 58L37 46M86 58 63 46" stroke="#fff" fill="none"/>
   </g>
   <circle cx="50" cy="33" r="16" fill="#243552"/>
   <path d="M44 30v4m12-4v4m-10 6q4 4 8 0" stroke="#fffbd2" fill="none" stroke-width="3.3" stroke-linecap="round"/>
   <ellipse cx="48" cy="76" rx="9" ry="5" fill="#fffeac" stroke="none"/>
  </g>${gold?glint:''}`);
 const nut=gold=>svg(`<g transform="rotate(22 50 50)" stroke="#512814" stroke-width="3.5" stroke-linejoin="round">
  <path d="M47 37Q52 20 65 10L70 17 53 37" fill="#7e4523"/>
  <path d="M52 29Q27 31 20 8Q49 2 52 29" fill="#82ac48"/>
  <path d="M32 15L49 26" stroke="#4e6c32"/>
  <path d="M20 43Q16 78 42 88L50 95 58 88Q83 78 80 43" fill="${gold?'#ffd242':'#d8792c'}"/>
  <path d="M67 55Q69 72 47 88Q76 78 76 55Z" stroke="none" fill="${gold?'#f4980f':'#b55525'}"/>
  <path d="M31 60q0 8 6 13" stroke="#ffeaac" stroke-width="6" stroke-linecap="round" fill="none"/>
  <path d="M16 48Q15 26 47 26Q86 24 85 48Q78 57 50 55Q20 56 16 48" fill="${gold?'#e89024':'#8e4628'}"/>
  <path d="M24 41l7 5 7-6 7 6 7-6 7 6 7-6 7 5m-39-9 6-4 6 4 6-4 7 4" fill="none" stroke="${gold?'#ffdd61':'#ca8355'}" stroke-width="3"/>
 </g>${gold?glint:''}`);
 const lamp=svg(`<path d="M32 34V21a18 18 0 0 1 36 0v13" fill="none" stroke="#cae7eb" stroke-width="5"/><path d="M24 34H76L72 83H28Z" fill="#263d5e" stroke="#b2d2ce" stroke-width="4"/>
 <path class="fuel" d="M30 37H70L67 79H33Z" fill="#ffff85"/>
 <path fill="#ffad38" d="M18 34 29 21H71L82 34ZM22 80H78L84 94H16Z"/>
 <path d="M39 42v17" stroke="#ffffeb" stroke-width="4" stroke-linecap="round"/>`);
 function init(kind){
   document.body.classList.add(kind);
   const badge=document.createElement('div');
   badge.className="load-meter";
   badge.innerHTML=(kind==='firefly'?lamp:nut(false))+'<span></span>';
   $('#download').before(badge);
 }
 function progress(score){
   const steps=Math.min(score/20,5);
   $('.load-meter span').textContent=steps+' / 5';
   $('.load-meter').style.setProperty('--empty',100-steps*20+'%');
   $('.load-meter').title=theme==='firefly'?'Lantern fill':'Acorns stashed';
 }
 function forest(base,night){
   const colors=night?
    ['#1c5572','#153e60','#122b4b','#0b1e3b','#3d6473','#619298','#4b877d','#193254','#265476','#d4e490','#87e1c9','#153353','#0f2945','#1d4056','#0e2645','#255368']:
    ['#fff1b6','#f3c76b','#d08a42','#8b4634','#c87d39','#ffde87','#c0793b','#538c8f','#84c4bd','#c38743','#d6a03a','#b74826','#8d3928','#ce6326','#7a3529','#df942c'];
   const keys='e5ed9e bcdb79 67a566 25594b e6c37a ffe3a4 d2df9e 50adbc e7ffff 66964d 396642 236752 184f49 347858 1b594c 508558'.split(' ');
   keys.forEach((key,i)=>{base=base.replaceAll('#'+key,colors[i])});
   let accents='';
   for(let i=0;i<62;i++){
     const x=i*181%766-61,y=(i*73+i*i*21)%672-16;
     accents+=night?`<circle class="spark" cx="${x}" cy="${y}" r="${i%3+1.3}" style="animation-delay:-${i%18/5}s" fill="#f8ff9c"/>`:
     `<path transform="translate(${x} ${y}) rotate(${i*43}) scale(${.55+i%4*.13})" d="M0 0Q-8-2-9-12l6 2 3-9 3 9 6-2Q8-2 0 0v5" fill="${['#ce5922','#bf3f23','#ce792e'][i%3]}" opacity=".68"/>`;
   }
   return base.replace('</svg>',accents+'</svg>');
 }
 return {
   firefly:{title:'Firefly Dash',icon:bug,landscape:base=>forest(base,true),progress,
     description:'Fill your lantern before the meadow goes dark. Get within 8 m of a firefly to catch its glow. Gold fills two spaces.',
     invitation:'Tap a firefly to follow its glow',miss:'It flew away! Follow another light.',
     catch:gold=>gold?'Golden glow! +40':'Light collected! +20',setup(){init('firefly')}},
   acorn:{title:'Acorn Rush',icon:nut,landscape:base=>forest(base,false),progress,
     description:'Help Wigo fill his stash before winter. Get within 8 m of an acorn before the squirrels do. Gold counts twice.',
     invitation:'Tap an acorn to guide Wigo',miss:'A squirrel got there first!',
     catch:gold=>gold?'Golden acorn! +40':'Acorn stashed! +20',
     setup(){init('acorn');$('#player').innerHTML='<img src="/images/wigo-chef.png" alt="Wigo">';$('.you').textContent='Wigo'}}
 };
})();
