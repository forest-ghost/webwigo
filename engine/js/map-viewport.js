// Shared Leaflet camera for Explorer and WebWigo. Coordinates are CSS pixels.
// Find the largest unobscured rectangle. Keep both alternatives for a floating
// sheet until we know where the toolbar and other panels end.
(function (root) {
  function available(frame, panels) {
    let rooms = [frame]
    const area = r => (r.right-r.left)*(r.bottom-r.top)
    for (const p of panels) {
      const next = []
      for (const r of rooms) {
        if (p.left >= r.right || p.right <= r.left || p.top >= r.bottom || p.bottom <= r.top) {
          next.push(r)
          continue
        }
        for (const part of [{...r, right:p.left}, {...r,left:p.right}, {...r,bottom:p.top}, {...r,top:p.bottom}])
          if (part.right-part.left >= 64 && part.bottom-part.top >= 54) next.push(part)
      }
      rooms = next.sort((a,b) => area(b)-area(a)).slice(0,32)
    }
    const r = rooms[0]
    return r && {...r, width:r.right-r.left, height:r.bottom-r.top}
  }
  if (typeof module === 'object' && module.exports) { module.exports = available; return }

  const overlays = ['#emulator-panel','#id-debug-panel','.mobile-category-bar','.map-target-card',
    '.skin-field-status','.skin-bear-settings','.wild-view','.orbit-panel','.map-status',
    '.fleet-active .fleet-fire','.fleet-active .fleet-hint','[data-map-overlay]']
  const labels = {player:'Follow player',target:'Follow target',pair:'Fit player and target',
    game:'Fit game area',free:'Free exploration'}
  root.attachMapViewport = function(L, map, player, host) {
    const box = map.getContainer()
    const controls = box.querySelector('.adventure-map-controls')
    const probe = document.createElement('div')
    probe.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;inset:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)'
    document.body.append(probe)
    const picker = document.createElement('select')
    picker.className = 'map-view-mode'
    picker.setAttribute('aria-label','Map view')
    picker.style.cssText = 'box-sizing:border-box;position:absolute;z-index:785;height:38px;max-width:155px;border-radius:18px;border:1px solid #6689ad;padding:0 6px;background:white;color:#123c64;font:600 13px system-ui;pointer-events:auto'
    for (const [id,label] of Object.entries(labels)) picker.add(new Option(label,id))
    box.append(picker)
    L.DomEvent.disableClickPropagation(picker)
    L.DomEvent.disableScrollPropagation(picker)
    let running=false, manual=false, requested, area, frameId, last='', dirty=false
    let moved=false, mode='free', preferred, targetPin
    const watched = new Set()
    const sizes = new ResizeObserver(() => schedule())
    const visible = el => el.offsetWidth && el.offsetHeight && !el.hidden && getComputedStyle(el).visibility !== 'hidden'
    function measure() {
      const f = box.getBoundingClientRect(), v = window.visualViewport, s = probe.getBoundingClientRect()
      const frame = {left:Math.max(f.left,s.left,v?.offsetLeft || 0), top:Math.max(f.top,s.top,v?.offsetTop || 0),
        right:Math.min(f.right,s.right,v ? v.offsetLeft+v.width : innerWidth),
        bottom:Math.min(f.bottom,s.bottom,v ? v.offsetTop+v.height : innerHeight)}
      const panels = []
      const elements = new Set(document.querySelectorAll(overlays.join(',')))
      for (const el of watched) if (!elements.has(el)) { sizes.unobserve(el); watched.delete(el) }
      for (const el of elements) {
        if (!watched.has(el)) { watched.add(el); sizes.observe(el) }
        if (!visible(el)) continue
        const p = el.getBoundingClientRect()
        panels.push(p)
      }
      return available(frame, panels)
    }
    function layout(r,f) {
      const x = Math.round(r.left-f.left), y = Math.round(r.top-f.top)
      const right = Math.round(f.right-r.right)
      const show = running && r.height >= 100 && r.width >= 175
      picker.hidden = !show
      if (show) {
        picker.style.left = (x+8)+'px'
        picker.style.top = (y+8)+'px'
        picker.style.width = Math.min(155,r.width-82)+'px'
      }
      if (controls) {
        controls.style.right = (right+10)+'px'
        controls.style.top = (y+8)+'px'
        controls.style.bottom = 'auto'
        controls.style.maxHeight = Math.max(46,r.height-14)+'px'
        controls.style.overflowY = 'auto'
        if (show && controls.offsetWidth && controls.offsetLeft < x+picker.offsetWidth+12)
          picker.style.top = (y+r.height-46)+'px'
      } else if (show) {
        const corner=box.querySelector('.leaflet-top.leaflet-left')
        if (corner && corner.offsetWidth && corner.getBoundingClientRect().top < r.top+48)
          picker.style.left = (x+Math.max(8,(r.width-picker.offsetWidth)/2))+'px'
      }
    }
    const target = () => host.target() || (targetPin && map.hasLayer(targetPin) && targetPin.getLatLng())
    function game() { return area?.bounds() || host.bounds() }
    function update() {
      frameId=0
      const r=measure(), f=box.getBoundingClientRect()
      if (!r || r.height<54 || r.width<64) { picker.hidden=true; last=''; return }
      const signature=[controls?.offsetWidth || 0,r.left-f.left,r.top-f.top,r.width,r.height,f.width,f.height].map(Math.round).join()
      if (signature!==last || dirty) layout(r,f)
      if (!running) {last='';return}
      const point=target(), bounds=game()
      picker.options[1].disabled=picker.options[2].disabled=!point
      picker.options[3].disabled=!bounds?.isValid()
      mode = requested || preferred || (area?'game':host.initial)
      if ((mode==='target'||mode==='pair')&&!point || mode==='game'&&!bounds?.isValid()) mode='player'
      picker.value = mode
      picker.title = 'Map view · '+labels[mode]
      if (!dirty && last===signature) return
      last=signature
      dirty=false
      if (mode==='free' || !host.ready()) return
      const here=player.getLatLng()
      if (mode==='pair' || mode==='game') {
        fit(mode==='pair'?L.latLngBounds([here,point]):bounds,area?.max || 19,r,area?.fine)
      } else center(mode==='target'?point:here,r)
    }
    function center(loc,r) {
      const f=box.getBoundingClientRect(), at=map.latLngToContainerPoint(loc)
      const delta=at.subtract([r.left-f.left+r.width/2,r.top-f.top+r.height/2]).round()
      if (delta.x || delta.y) map.panBy(delta,{animate:false})
    }
    function fit(b,max=19,r=measure(),fine=false) {
      if (!r || !b?.isValid()) return
      const f=box.getBoundingClientRect(), snap=map.options.zoomSnap
      const pad=Math.min(32,r.width*.12,r.height*.13)
      try {
        if (fine) map.options.zoomSnap=.1
        map.fitBounds(b,{paddingTopLeft:[r.left-f.left+pad,r.top-f.top+Math.min(52,r.height*.23)],
          paddingBottomRight:[f.right-r.right+Math.min(controls?68:44,r.width*.25),f.bottom-r.bottom+pad],
          maxZoom:max,animate:false})
      } finally { map.options.zoomSnap=snap }
    }
    function schedule(force=false) {
      dirty ||= force===true
      if (!frameId) frameId=requestAnimationFrame(update)
    }
    function choose(value) {
      requested=value
      manual=true
      schedule(true)
    }
    function pause() { moved=true; if (running && requested!=='free') choose('free') }
    picker.onchange=()=>choose(picker.value)
    picker.hidden=true
    map.on('dragstart boxzoomstart',pause)
    map.on('resize',()=>schedule(true))
    box.addEventListener('wheel',e=>{if (!picker.contains(e.target) && map.scrollWheelZoom?.enabled()) pause()},{passive:true})
    box.addEventListener('touchstart',e=>{if (e.touches.length>1) pause()},{passive:true})
    box.addEventListener('dblclick',pause)
    box.addEventListener('click',e=>{if (e.target.closest('.leaflet-control-zoom,.map-zoom')) pause()},true)
    box.addEventListener('keydown',e=>{if (e.target===box && /^(Arrow.*|[+=-])$/.test(e.key)) pause()})
    player.on('move',()=>{if (running && mode!=='free' && mode!=='target') schedule(true)})
    player.on('dragstart',pause)
    window.addEventListener('resize',schedule)
    window.visualViewport?.addEventListener('resize',schedule)
    window.visualViewport?.addEventListener('scroll',schedule)
    document.addEventListener('transitionend',schedule)
    document.addEventListener('animationend',schedule)
    // Moving sheets can finish on a compositor transform without resizing.
    let settled
    function settle(){
      schedule()
      clearTimeout(settled)
      settled=setTimeout(()=>schedule(true),450)
    }
    sizes.observe(box)
    if (controls) sizes.observe(controls)
    const selector=overlays.join(',')
    new MutationObserver(records=>{
      if (records.some(m=>m.target===document.documentElement || m.target.matches?.(selector+',.emulator-dialog') ||
        m.type==='childList' && [...m.addedNodes,...m.removedNodes].some(n=>n.matches?.(selector)))) settle()
    }).observe(document.body,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden']})
    schedule()
    return {
      measure,fit,pause,choose,
      start(){ running=true; schedule(true) },
      reset(){ running=moved=manual=false; area=requested=preferred=targetPin=null; picker.hidden=true; schedule(true) },
      refresh(){ if (running) schedule(true) },
      prefer(value){ preferred=Object.hasOwn(labels,value)?value:null; schedule(true) },
      field(id,bounds,max,fine=false){
        if (!bounds && area?.id!==id) return
        area=bounds?{id,bounds,max,fine}:null
        if (!manual) requested=null
        schedule(true)
      },
      selected(pin){targetPin=pin; schedule(true)},
      locate(zoom){
        map.stop().closePopup()
        if (zoom!=null) map.setView(player.getLatLng(),zoom,{animate:false})
        // In the simulator the first crosshair is a one-shot action. Keep
        // scripted moves visible relative to start until follow is requested.
        if (host.initial==='free' && !manual && !moved) {
          const r=measure()
          if (r) center(player.getLatLng(),r)
        } else choose('player')
      },
      get mode(){return mode}
    }
  }
})(typeof window==='undefined'?globalThis:window)
