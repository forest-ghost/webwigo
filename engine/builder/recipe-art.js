"use strict";
// Cards and saved adventures use the same illustration, even after a draft is renamed.
const recipeCover=(()=>{
 const assets=new URL("../images/",document.currentScript.src);
 const picture=file=>'<img class="book-object" src="'+assets+file+'" alt="">';
 // Distance is drawn with strokes to stay legible at the small card size.
 const distance='<g stroke="#bffac3" stroke-width="2.8"><path d="M-17 -6L-21 2H-11M-14 -4V6M-6 -5C-2 -10 6 -6 1 -1L-6 6H3"/><path d="M9 6V-1M9 1Q14 -4 15 1V6M15 1Q21 -4 21 1V6" stroke-width="2.4"/></g>';
 const needle='<path fill="#2271af" d="M0 29L-9 0H9Z"/><path fill="#f95133" d="M0 -29L9 0H-9Z"/><path fill="#ff9470" stroke="none" d="M-1 -19V-2H-7Z"/><path fill="#84cceb" stroke="none" d="M1 19V2H7Z"/><circle r="5.3" fill="#ffca4b"/>';
 const icon=(inside)=>'<svg class="book-object" viewBox="0 0 100 100" fill="none" stroke="#45261f" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+inside+'</svg>';
 const pin=(x,y)=>`<g transform="translate(${x} ${y})">
   <path d="M0 16Q-11 4-11-2a11 11 0 1 1 22 0Q11 4 0 16Z" fill="#138c86"/>
   <path d="M-7-5q2-5 7-5" stroke="#8befce" stroke-width="2"/>
   <circle cy="-2" r="4" fill="#fff7d8" stroke-width="2"/>
 </g>`;
 const images={
   bear:icon('<circle cx="22" cy="25" r="15" fill="#98512b"/><circle cx="78" cy="25" r="15" fill="#98512b"/><g fill="#643322" stroke="none"><circle cx="22" cy="25" r="8"/><circle cx="78" cy="25" r="8"/></g><path d="M11 58Q11 18 50 15Q89 18 89 58Q92 85 50 88Q8 85 11 58Z" fill="#bb7136"/><path stroke="#f0a755" d="M24 35q7-11 22-13" stroke-width="5"/><path fill="#ffe0a6" d="M27 68Q27 49 50 49Q73 49 73 68Q73 83 50 84Q27 83 27 68Z" stroke-width="2.4"/><g fill="#45261f"><circle cx="33" cy="45" r="3"/><circle cx="67" cy="45" r="3"/><path d="M42 57q8-3 16 0q2 3-8 9q-10-6-8-9z"/></g><path d="M50 66v4q-6 7-11 0m11 0q6 7 11 0"/><path d="M22 55h4m48 0h4" stroke="#fbac76" stroke-width="4"/>'),
   pursuit:icon('<g transform="rotate(22 50 50)"><path fill="#9a602d" d="M45 33Q48 21 42 11L51 9Q57 21 54 31"/><path d="M49 20Q57 0 86 6Q74 24 49 20Z" fill="#68a649"/><path fill="#e39432" d="M21 44Q19 80 48 88L50 94L54 88Q81 78 79 44Z"/><path d="M32 57Q31 68 39 75" stroke="#ffda76" stroke-width="6"/><path fill="#a25831" d="M17 45C17 16 83 16 83 45Q83 54 50 54T17 45Z"/><path stroke="#703a26" d="M27 37L34 43L41 36L48 43L55 36L62 43L69 36L75 41"/></g>'),

   lights:icon(`<path d="M36 17Q56 17 61 34M30 50H55M36 85Q59 85 67 70"
      stroke="#24565c" stroke-dasharray="3 6" stroke-width="4"/>
    ${pin(21,15)}${pin(13,48)}${pin(21,81)}
    <ellipse cx="74" cy="77" rx="12" ry="3" stroke="none" fill="#37756c" opacity=".28"/>
    <path d="M74 76C68 68 51 54 51 39a23 23 0 0 1 46 0C97 54 80 68 74 76Z" fill="#ff782f" stroke-width="3.6"/>
    <path d="M56 36q3-14 18-15" stroke="#ffc34e" stroke-width="4"/>
    <circle cx="74" cy="39" r="16" fill="#fff5d4" stroke-width="2.6"/>
    <path d="M68 34c1-7 13-7 12 0 0 5-6 4-6 9m0 5v.3" stroke-width="4.6"/>`),
   treasure:icon(`<g transform="rotate(-7 50 50)">
    <path fill="#8a4026" d="M10 47V34Q10 17 29 17H70Q86 17 90 32V49Z"/>
    <path fill="#d36a24" d="M12 46V34Q14 22 30 22H68Q85 22 87 34V46Z" stroke="none"/>
    <path d="M16 35H87M34 27h20m-16 14h12" stroke="#8d3e18" stroke-width="2"/>
    <path fill="#ab4920" d="M12 47H88L85 81Q85 85 79 85H20Q15 85 15 81Z"/>
    <path d="M15 63H85M16 73H84" stroke="#63321e" stroke-width="2"/>
    <path d="M32 58h10m20 0h13m-46 10h11m18 10h13" stroke="#f5933e" stroke-width="2"/>
    <path fill="#ffbd36" d="M13 43V32Q13 17 29 17H38Q26 19 25 35V43L29 85H18Q15 85 15 81ZM62 17H71Q88 17 89 33V45L85 81Q85 85 82 85H72L76 43V33Q75 21 62 17Z"/>
    <rect x="8" y="43" width="84" height="11" rx="3" fill="#ffcf51"/>
    <path d="M14 46H82M19 34Q19 26 25 23" stroke="#fff3a1"/>
    <path fill="#ffca39" d="M39 41H61V60Q51 70 39 60Z"/>
    <circle cx="50" cy="49" r="4" stroke="none" fill="#482a25"/><path d="M50 51v6" stroke-width="5"/>
    <path d="M22 74h.1M79 74h.1M82 37h.1M19 37h.1" stroke-width="4"/>
   </g><path fill="#ffeb8c" stroke="#fffbcd" stroke-width="1.5" d="M82 3Q82 14 93 15Q82 16 82 27Q80 16 70 15Q81 14 82 3ZM10 16L12 22L18 24L12 26L10 32L8 26L2 24L8 22Z"/>`),
   book:picture("icon-recipes.png"),
   tour:icon(`<g transform="rotate(6 50 50)"><path fill="#ffb029" d="M12 51V29Q12 13 31 13H72Q91 13 91 32V58Q91 74 70 74H51L29 92L31 74Q12 74 12 54Z"/><path fill="#fff3bd" d="M9 49V24Q9 9 29 9H68Q87 9 87 26V51Q87 67 68 67H46L28 82L29 67Q9 67 9 49Z"/><path d="M36 29C36 13 63 13 63 28Q63 36 54 39Q48 41 48 46M48 56v.2" stroke="#f15b36" stroke-width="8"/></g>`),
   eggs:icon(`<g transform="rotate(-20 27 52)"><path fill="#ff9085" d="M28 21C10 21-4 73 27 73S44 21 28 21Z"/><path d="M11 49l8-5 9 7 9-7 8 5" stroke="#fff5b1" stroke-width="6"/></g><g transform="rotate(20 72 52)"><path fill="#a397ed" d="M72 21C54 21 40 73 71 73S88 21 72 21Z"/><path d="M56 49h29" stroke="#fff1ba" stroke-width="7" stroke-dasharray="1 11"/></g><path fill="#ffda4e" d="M50 33C30 33 13 89 50 89S70 33 50 33Z"/><path d="M31 62Q41 75 50 62Q60 75 69 62" stroke="#fff8d4" stroke-width="6"/>`),
   story:icon(`<path fill="#97481e" d="M43 12H57V94H43Z"/><path fill="#ffbf4c" d="M14 15H78L94 28L78 41H14ZM84 49H23L6 62L23 75H84Z"/><path stroke="#fff9db" stroke-width="5" d="M32 28H71L64 21M71 28L64 35M67 62H31L38 55M31 62L38 69"/><path d="M22 28H23M74 62H75"/>`),
   chase:icon(`<path fill="#f48636" d="M18 47L11 9Q31 12 42 28Q50 25 58 28Q69 12 89 9L82 47L91 66L54 88H46L9 66Z"/><path fill="#7b3522" stroke="none" d="M23 37L19 19L34 30ZM77 37L81 19L66 30Z"/><path fill="#fff1cf" d="M10 65Q23 54 42 73Q51 81 58 73Q77 54 90 65L55 88H45Z"/><path stroke-width="6" d="M34 53v2M66 53v2"/><path fill="#462520" d="M43 74Q50 71 57 74L50 81Z"/>`),
   fleet:icon(`<circle cx="73" cy="32" r="18" fill="#ffce65" stroke="none"/><path fill="#fa7132" d="M44 38V7L61 12L44 19"/><path fill="#5786a2" d="M32 55V38H44V29H58V53Z"/><path fill="#abcddd" d="M39 30H62V40H39Z"/><path d="M19 54V47H29V53M66 51L83 40M70 57L88 46"/><path fill="#214565" d="M6 55L94 49L79 74H22Z"/><path fill="#fa7132" stroke="none" d="M16 66L83 61L77 71H22Z"/><path d="M5 80q10-10 22 0q11-10 23 0q12-10 23 0q10-10 22 0" stroke="#147993" stroke-width="8"/><path d="M5 77q10-10 22 0q11-10 23 0q12-10 23 0q10-10 22 0" stroke="#e1ffff" stroke-width="4"/>`),
   trivia:icon(`<rect x="13" y="15" width="56" height="72" rx="7" transform="rotate(-15 41 51)" fill="#f97348"/><g transform="rotate(10 57 48)"><rect x="29" y="10" width="57" height="75" rx="7" fill="#fff0c9"/><path fill="#ffbc27" d="M58 23L65 38L81 40L69 52L72 68L58 60L43 68L46 52L35 40L51 38Z"/></g>`),
   race:icon(`<path d="M40 8H60V18H40ZM73 24L81 16L88 23L80 31Z" fill="#ffaf2d"/><circle cx="50" cy="56" r="36" fill="#fc7537"/><circle cx="50" cy="56" r="28" fill="#fff5d8"/><path d="M50 33v5M50 74v5M27 56h5M68 56h5M50 42v14l12 6" stroke-width="4"/><circle cx="50" cy="56" r="3" fill="#512f2b"/>`),
   blank:picture("icon-advanced.png"),
  reverse:icon(`<g transform="rotate(-10 50 48)">
    <rect x="60" y="4" width="12" height="23" rx="5" fill="#39536a"/>
    <rect x="21" y="16" width="60" height="79" rx="13" fill="#c25e27"/>
    <rect x="19" y="13" width="60" height="78" rx="12" fill="#ffba32"/>
    <path stroke="#fff2a5" d="M24 33V26Q24 18 32 18H49"/>
    <rect x="26" y="23" width="46" height="45" rx="5" fill="#d4edd5"/>
    <path d="M30 45L50 33L68 41" stroke="#99c79e" stroke-width="4"/>
    <path d="M49 51Q38 40 38 35A11 11 0 1 1 60 35Q60 40 49 51Z" fill="#fb5e3a" stroke-width="2.5"/>
    <circle cx="49" cy="35" r="3.7" fill="#fff6d1" stroke-width="2"/>
    <path d="M26 50H72V63Q72 68 67 68H31Q26 68 26 63Z" fill="#183e44"/>
    <g transform="translate(49 59) scale(.8 .74)">${distance}</g>
    <circle cx="49" cy="79" r="6.5" fill="#fa6336"/><path d="M30 79H36M62 79H68"/>
   </g>`),
  temperature:icon(`<g transform="rotate(12 50 50)">
    <path d="M36 58V21A14 14 0 0 1 64 21V58A21 21 0 1 1 36 58Z" fill="#ffbd43"/>
    <path d="M42 61V21A8 8 0 0 1 58 21V61A15 15 0 1 1 42 61Z" fill="#fff6dd" stroke-width="2.4"/>
    <path stroke="#ed5031" stroke-width="8" d="M50 72V34"/><circle cx="50" cy="73" r="11" fill="#ef5230" stroke="none"/>
    <path d="M43 73Q43 69 47 67" stroke="#ffd995"/>
    <path d="M58 24H63M58 33H63M58 42H63M58 51H63" stroke-width="2"/>
   </g>
   <g transform="translate(20 45)" stroke="#336994"><path d="M0-14V14M-12-7L12 7M-12 7L12-7" stroke="#fff9da" stroke-width="8"/>
   <path d="M0-14V14M-12-7L12 7M-12 7L12-7M-4-11L0-8L4-11M-4 11L0 8L4 11" stroke="#2481c5" stroke-width="3.7"/></g>
   <path fill="#ff5e36" d="M81 65C67 65 67 53 73 46L76 50Q81 42 77 34C94 42 99 64 81 65Z" stroke-width="2.8"/>
   <path fill="#ffdf58" stroke="none" d="M81 63Q74 61 80 53L81 55L84 49Q91 59 81 63Z"/>`),
  compass:icon(`<g transform="rotate(-9 50 50)">
    <path fill="#fff4d0" d="M8 17L32 8L57 19L82 10V71L57 80L32 69L8 78Z"/>
    <path fill="#abd190" stroke="none" d="M10 19L30 11V34L10 42ZM34 47L56 36V77L34 68ZM59 22L80 14V44H59Z"/>
    <path stroke="#70bcd9" stroke-width="5" d="M14 67L24 52L41 55L47 28L56 24"/>
    <path d="M32 10V68M57 19V78" stroke-width="2"/>
    <path stroke="#ec5f36" stroke-width="3.8" stroke-dasharray="3 6" d="M19 33Q11 58 36 38T72 32"/>
   </g>
   <circle cx="63" cy="64" r="30" fill="#ee8926"/><circle cx="63" cy="61" r="30" fill="#ffca45"/>
   <circle cx="63" cy="61" r="23" fill="#fff4ce" stroke-width="2.5"/>
   <path d="M63 43V46M63 76V79M45 61H48M78 61H81" stroke-width="2.5"/>
   <g transform="translate(63 61) rotate(35) scale(.71)" stroke-width="3.8">${needle}</g>`)
 };

 const covers={
   Blank:["blank","Start with an empty storyboard and add your own stops."],
   tour:["tour","Ask a question at each stop to unlock the next one.","Q&A Tour"],
   "Story Walk":["book","Guide players along a trail, one story at a time."],
   story:["story","Meet a character, collect an item, and choose a path.","Story Adventure"],
   treasure:["treasure","Solve a riverside clue and unlock a chest."],
   lights:["lights","Visit three or more zones in any order to reveal the hidden final."],
   reverse:["reverse","Use a distance meter to find the cache."],
   temperature:["temperature","Follow the thermometer to the hidden final."],
   compass:["compass","Follow the needle to a hidden final."],
   eggs:["eggs","Find three eggs in changing hiding spots."],
   chase:["chase","Catch a fox or escape a ghost."],
   fleet:["fleet","Walk the grid and choose a shot to find the hidden fleet."],
   bear:["bear","Track a bear that moves through an area you choose."],
   pursuit:["pursuit","Race to catch fireflies, collect acorns or spot moles."],
   trivia:["trivia","Solve a quiz anywhere you like."],
   game:["race","Reach the targets before time runs out."]
 };

 return template=>{
   const [kind,copy,label]=covers[template.mode??template.title]??["blank",template.description];
   const art=document.createElement("span");
   art.setAttribute("aria-hidden","true");
   art.innerHTML=images[kind];
   return {kind,copy,label,art};
 };
})();
