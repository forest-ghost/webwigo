// The completion notice belongs to the current playthrough. It is never a Lua
// prompt and must not take focus, require a reply or send a profile receipt.
define([], function() {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)")
  const select = document.getElementById("id-completion-style")

  const notice = document.createElement("div")
  notice.id = "id-emul-completion"
  notice.hidden = true
  notice.setAttribute("role", "status")
  notice.setAttribute("aria-atomic", "true")
  notice.innerHTML = `
    <div class="finish-stage">
      <canvas aria-hidden="true" hidden></canvas>
      <div class="finish-medal" aria-hidden="true">
        <img src="img/summit-gold.webp" alt="">
        <span class="finish-glints"><b>✦</b><b>✦</b><b>✦</b><b>✦</b></span>
      </div>
      <div class="finish-copy"><strong>Adventure complete!</strong><span></span></div>
    </div>`
  const title = notice.querySelector(".finish-copy span")
  const canvas = notice.querySelector("canvas")
  let timer, frame

  function clear() {
    cancelAnimationFrame(frame)
    clearTimeout(timer)
    notice.hidden = true
    canvas.hidden = true
    title.textContent = ""
  }

  function show(name) {
    const mode = reduced.matches ? "simple" : select.value
    title.textContent = name
    notice.dataset.mode = mode
    notice.hidden = false
    timer = setTimeout(clear, 6000)
    if (mode !== "simple") frame = requestAnimationFrame(() => animate(mode))
  }

  function animate(mode) {
    const ctx = canvas.getContext("2d")
    if (!ctx) return
    const stage = canvas.parentElement
    const width = stage.clientWidth, height = stage.clientHeight
    if (!width || !height) return
    const scale = Math.min(window.devicePixelRatio || 1, 2)
    canvas.width = width * scale
    canvas.height = height * scale
    ctx.setTransform(scale, 0, 0, scale, 0, 0)
    canvas.hidden = false
    const start = performance.now()
    const duration = mode === "fireworks" ? 1850 : 1550
    function tick(now) {
      const t = Math.max(0, (now - start) / duration)
      if (t >= 1 || reduced.matches) {
        canvas.hidden = true
        return
      }
      paint(ctx, width, height, mode, t)
      frame = requestAnimationFrame(tick)
    }
    tick(start)
  }

  const colors=['#ffe185','#70e2ed','#ff9d5b','#ff7894','#f8fbff','#8af1c0'];
  function paint(ctx, width, height, mode, t) {
    ctx.clearRect(0,0,width,height);
    if (mode === "confetti") {
      for(let i=0;i<112;i++){
        const u=t-(i%13)*.012;
        if(u<0) continue;
        const speed=.36+(i*37%97)/118;
        const x=(i%2?width:0)+(i%2?-1:1)*width*speed*u+10*Math.sin(i+u*9);
        const y=height*(.89-(1.8+(i*61%101)/68)*u+2.85*u*u);
        ctx.save();
        ctx.translate(x,y);
        ctx.rotate(i+u*(5+i%8));
        ctx.globalAlpha=Math.min(1,(1-t)*4);
        ctx.fillStyle=colors[(i*7+Math.floor(i/9))%colors.length];
        ctx.fillRect(-2,-4,4,8*Math.cos(i+u*15));
        ctx.restore();
      }
    }else{
      const bursts=[[.08,.4,0,1],[.92,.39,.07,3],[.19,.22,.18,0],[.81,.18,.27,1],[.06,.32,.48,3],[.94,.33,.51,0]];
      for(let i=1;i<83;i++){
        const x=(i*331%109)/109,y=(i*73%103)/103;
        if(x>.24&&x<.76&&y>.16)continue;
        ctx.fillStyle=colors[i%6];
        ctx.globalAlpha=.45+.4*Math.sin(i+12*t);
        ctx.fillRect(width*x,height*y,1.8,1.8);
      }
      for(const [x,y,delay,color] of bursts){
        const age=(t-delay)/.57;
        if(age<0||age>1)continue;
        for(let j=0;j<32;j++){
          const a=j*Math.PI/16+delay;
          const r=(j%3===0?38:60)*Math.min(1,width/390)*(1-Math.pow(1-age,3));
          const dx=Math.cos(a),dy=Math.sin(a);
          const px=width*x+r*dx,py=height*y+r*dy+27*age*age;
          ctx.globalAlpha=Math.min(1,(1-age)*2.1);
          ctx.strokeStyle=colors[j%4===0?4:color];
          ctx.lineWidth=1.6;
          ctx.lineCap='round';
          ctx.beginPath();ctx.moveTo(px,py);ctx.lineTo(px-dx*(18-14*age),py-dy*(18-14*age));ctx.stroke();
          ctx.fillStyle=ctx.strokeStyle;ctx.fillRect(px+dx*5,py+dy*5,1.8,1.8);
        }
      }
      ctx.globalAlpha=1;
    }
  }

  return {notice, show, clear}
})
