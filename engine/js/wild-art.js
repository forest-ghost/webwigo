// Small, fixed illustrated symbols. Never interpolate cartridge text into markup.
function wildArt(name){
 const line='#20343a',cream='#ffefce',white='#fff9eb';
 const oval=(x,y,rx,ry,c,sw=2.8)=>'<ellipse cx="'+x+'" cy="'+y+'" rx="'+rx+'" ry="'+ry+'" fill="'+c+'" stroke-width="'+sw+'"/>';
 const path=(d,c='none',sw=2.8)=>'<path d="'+d+'" fill="'+c+'" stroke-width="'+sw+'"/>';
 const pair=a=>a+'<g transform="translate(100 0)scale(-1 1)">'+a+'</g>';
 const svg=a=>'<svg viewBox="0 0 100 100" class="book-object" aria-hidden="true" xmlns="http://www.w3.org/2000/svg" fill="none" stroke="'+line+'" stroke-linejoin="round" stroke-linecap="round" stroke-width="3">'+a+'</svg>';
 const eyes=(x=34,y=51)=>pair(oval(x,y,4.3,6,line,0)+oval(x+1,y-2,1.55,1.65,'white',0));
 const ears=c=>pair(oval(25,30,12,12,c)+oval(25,30,6.5,6.5,'#d5815b',0));
 const face=(c,w=32)=>oval(50,55,w,32,c);
 const nose=()=>oval(50,68,18,12,cream,0)+path('M44 63 Q50 60 56 63L50 68Z',line)+path('M50 68Q47 74 42 70 M50 68Q53 74 58 70',undefined,2);
 const spikes=(c)=>path('M17 49L9 32 23 30 19 13 37 18 47 5 60 18 74 10 76 28 92 29 82 46Z',c);
 const dino=(c,s)=>face(c,33)+pair(oval(29,39,4,3,s,0)+oval(36,33,2.5,2.3,s,0))+eyes(33,48)+oval(50,71,28,16,s)+pair(oval(41,65,2.7,2.7,line,0))+path('M33 73Q50 81 67 73');
 switch(name){
 case 'Camera':return svg(path('M19 23H31V33H19Z','#fc8149')+path('M12 37Q12 29 21 29H34L40 19H61L67 29H81Q89 29 89 38V74Q89 81 81 81H19Q11 81 11 74Z','#ffbd53')+path('M12 43H88V69H12Z','#31615c')+oval(50,55,23,23,cream)+oval(50,55,16,16,'#1d5266')+oval(44,49,5,5,'#91ede7',0)+oval(75,36,3.2,3.2,white,1.8));
 case 'Lion':return svg(path('M50 6L63 13 77 13 81 25 93 34 89 48 95 62 81 72 77 87 60 87 50 96 34 88 19 87 16 73 5 62 11 47 7 33 20 25 26 12 39 14Z','#d66624')+ears('#ffbf55')+face('#ffc454',29)+eyes()+nose());
 case 'Panda':return svg(ears('#293c44')+face(white,37)+pair(oval(33,51,11,14,'#31434c',0)+oval(33,50,6.5,8,white,0))+eyes(33,50)+nose());
 case 'Tiger':return svg(ears('#ff9134')+face('#ff993c',35)+pair(path('M18 45L27 48 17 51M17 57L27 59 21 64M34 28L39 39 41 26',line,2))+path('M46 24L50 40 54 24Z',line,2)+eyes()+nose());
 case 'Elephant':return svg(pair(oval(24,52,20,30,'#829ec2')+oval(21,53,12,20,'#e4b4bd',0))+face('#a6c4dc',26)+eyes(37,49)+pair(path('M35 60Q26 73 23 67Q23 83 38 75Z',white))+path('M41 60L40 80Q41 98 65 91Q80 85 69 76Q55 87 58 63','#a6c4dc')+path('M42 68H51M41 76H49',undefined,2));
 case 'Giraffe':case 'Zebra':{
 const giraffe=name==='Giraffe',fur=giraffe?'#ffcd61':white;
 return svg((giraffe?pair(path('M35 31L30 12H38L43 31','#e7a14d')+oval(33,12,6,6,'#aa612f')):path('M37 34L38 13 47 18 57 7 61 29',line))+pair(path('M32 35Q25 18 7 24Q11 46 31 43Z',fur))+face(fur,26)+(giraffe?pair(oval(34,35,6,5,'#b66231',0)+oval(27,60,4,5,'#b66231',0))+oval(52,31,7,6,'#b66231',0):pair(path('M27 41L39 44 33 36M26 56L37 59 30 63M39 27L47 36 45 24',line,2)))+eyes(37,50)+oval(50,74,25,16,giraffe?'#eeaa67':'#8092a1')+pair(oval(41,70,2,3,line,0))+path('M44 80Q50 84 56 80',undefined,2));
 }
 case 'Triceratops':return svg(spikes('#da6d4b')+oval(50,41,38,28,'#f3905e')+dino('#f3a35c','#ffdf94')+pair(path('M30 39L13 14 21 46Z',white))+path('M45 59L50 46 55 59Z',white));
 case 'Stegosaurus':return svg(spikes('#ff8355')+dino('#5eb9a3','#b7ebb5'));
 case 'Ankylosaurus':return svg(pair(path('M29 44L6 32 18 56 5 65 31 72Z','#ffe1a5'))+dino('#a588ce','#dfc3ec')+path('M23 34L32 20 50 14 68 20 77 34 50 39Z','#78639d')+path('M36 22L50 37 63 22',undefined,2));
 case 'Brachiosaurus':return svg(path('M27 94Q41 74 27 47H68L75 94','#63b5cb')+oval(42,88,5,4,'#3486ab',0)+'<g transform="translate(7 -2)scale(.86)">'+dino('#6ad0df','#bcf2df')+'</g>');
 case 'Raptor':return svg(path('M36 29L49 4 53 22 73 7 68 38Z','#ff9147')+dino('#4eb699','#a6e493')+pair(path('M19 34L41 40 28 30','#1b827a',2)+path('M35 75L40 83 44 77',white,1.5)));
 case 'T. rex':return svg(dino('#93c759','#d2ed8b')+pair(path('M25 33L42 40',undefined,5)+path('M32 73L38 83 44 76Z',white,1.7)));
 default:return '';
 }
}
