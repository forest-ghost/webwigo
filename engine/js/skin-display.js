// Optional v1 menu paint and marker artwork. Only the player's media reader
// can supply an image. An unavailable slot leaves the current theme or pin.
const skinDisplay = (() => {
  const hex = value => typeof value === 'string' && /^[0-9a-f]{6}$/i.test(value);
  const range = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  const imageURL = src => typeof src === 'string' &&
    (/^blob:[a-z0-9:/.-]+$/i.test(src) || /^data:image\/(jpeg|png|gif);base64,[a-z0-9+/]+=*$/i.test(src));
  function media(art, slot) {
    const id = range(slot, 9) && art?.[slot];
    return range(id, 65535) && id > 0 ? id : null;
  }

  function foreground(accent) {
    const [r,g,b] = accent.match(/../g).map(s => parseInt(s,16)/255)
      .map(n => n <= .04045 ? n/12.92 : ((n+.055)/1.055)**2.4);
    return .2126*r + .7152*g + .0722*b > .179 ? '#000' : '#fff';
  }

  function paint(el, spec, art, getImage) {
    const v = spec.menuPaint;
    if (v?.v !== 1 || ![v.from,v.to,v.ink,v.tint,spec.accent].every(hex) ||
        !range(v.angle,360) || ![v.x,v.y,v.opacity].every(n => range(n,100))) return;
    function apply(surface) {
      if (!el.isConnected) return;
      el.style.setProperty('--surface', surface);
      el.style.setProperty('--ink', '#' + v.ink);
      el.style.setProperty('--on-accent', foreground(spec.accent));
      el.dataset.customMenu = v.mode;
    }
    if (v.mode === 'solid') apply('#' + v.from);
    if (v.mode === 'gradient') apply('linear-gradient('+v.angle+'deg,#'+v.from+',#'+v.to+')');
    if (v.mode !== 'photo') return;
    const id = media(art, v.slot);
    if (!id) return;
    getImage(id, src => {
      if (!el.isConnected || !imageURL(src)) return;
      const photo = new Image();
      photo.onload = () => {
        const tint = '#' + v.tint + Math.round(255*v.opacity/100).toString(16).padStart(2,'0');
        apply('linear-gradient('+tint+','+tint+'),url("'+src+'") '+v.x+'% '+v.y+'% / cover no-repeat #'+v.from);
      };
      photo.src = src;
    });
  }

  // Leaflet can replace a divIcon in place when a user selects a zone.
  // Reconcile decoration after the player's own marker and inventory events.
  function bind(player, markers, wig, model) {
    let pins, art, zones, frame, menu;
    const cache = new Map(), images = new Map();
    function clear() {
      menu = pins = art = zones = null;
      cache.clear();
      for (const img of images.values()) img.remove();
      images.clear();
    }
    function sync() {
      frame = null;
      if (!pins) return;
      const wanted = new Map();
      function assign(marker, slot) {
        const id = media(art,slot), node = marker?.getElement();
        if (id && node?.isConnected) wanted.set(node,id);
      }
      assign(player,pins.player);
      const named = new Map();
      for (const zone of zones) named.set(zone.name,named.has(zone.name) ? null : zone.idx);
      for (const entry of pins.zones) {
        if (typeof entry?.name !== 'string') continue;
        const id = named.get(entry.name);
        if (id != null) assign(markers.get(id),entry.icon);
      }
      for (const [node,img] of images) {
        if (String(wanted.get(node)) !== img.dataset.media) {
          img.remove();
          images.delete(node);
        }
      }
      for (const [node,id] of wanted) {
        if (!cache.has(id)) {
          cache.set(id,null);
          const owner = menu;
          wig.getImage(id, src => {
            if (owner !== menu || !imageURL(src)) return;
            cache.set(id,src);
            schedule();
          });
        }
        const src = cache.get(id);
        if (!src) continue;
        let img = images.get(node);
        if (!img) {
          img = new Image();
          img.alt = '';
          img.draggable = false;
          img.dataset.skinPin = node === player.getElement() ? 'player' : 'zone';
          img.dataset.media = String(id);
          img.hidden = true;
          img.onload = () => { img.hidden = false; };
          img.onerror = () => { img.remove(); if (cache.get(id) === src) cache.set(id,null); };
          images.set(node,img);
          img.src = src;
        }
        if (img.parentNode !== node) node.append(img);
      }
    }
    function schedule() {
      if (pins && frame == null) frame = requestAnimationFrame(sync);
    }
    model.on('evt-map-reset',clear);
    wig.on('evt-wig-refresh-objects',catalog => {
      const candidates = catalog.inven.filter(item => item.skinMenu)
        .map(item => [item,readSkin(item)]).filter(([,spec]) => spec);
      if (candidates.length !== 1) return clear();
      const [item,spec] = candidates[0], next = spec.mapPins;
      if (!Array.isArray(next?.zones) || next.zones.length > 100 || !item.skinMenu.art) return clear();
      if (item.skinMenu.json !== menu?.json || item.idx !== menu?.idx) {
        clear();
        menu = {json:item.skinMenu.json,idx:item.idx};
      }
      art = item.skinMenu.art;
      pins = next;
      zones = catalog.zones;
      schedule();
    });
    return schedule;
  }
  return {paint,bind};
})();
if (typeof module !== 'undefined') module.exports = skinDisplay;
