define(["lib/m_gps"], function(gps) {
  const compassBlue = getComputedStyle(document.documentElement).getPropertyValue("--webwigo-blue").trim();
  const cards = ["N", "E", "S", "W"];
  const point = (angle, radius) => {
    const radians = angle * Math.PI / 180;
    return [100 + radius * Math.sin(radians), 100 - radius * Math.cos(radians)];
  };
  let headingUp = true;
  try { headingUp = localStorage.getItem("explorer-compass-mode") !== "north"; } catch {}
  let deviceHeading;
  let active;

  // Zone outlines, so distances follow every GPS fix instead of waiting for
  // the cartridge to refresh: distance to the nearest edge, 0 inside.
  const outlines = new Map();
  function setZone(id, points) {
    if (points && points.length > 2) outlines.set(id, points.map(p => ({lat:+p.lat, lng:+p.lng})));
    else outlines.delete(id);
  }
  function live(target) {
    const ring = target && outlines.get(target.idx);
    const fix = gps.getPlayerLocation();
    // The engine has the last word on being inside.
    if (!ring || target.inside || !Number.isFinite(fix.accuracy)) return target;
    const kx = 111320 * Math.cos(fix.lat * Math.PI / 180), ky = 110540;
    const pts = ring.map(p => ({x:(p.lng - fix.lng) * kx, y:(p.lat - fix.lat) * ky}));
    let inside = false, best = Infinity, bx = 0, by = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[j], b = pts[i];
      if ((a.y > 0) !== (b.y > 0) && 0 < (b.x - a.x) * (0 - a.y) / (b.y - a.y) + a.x) inside = !inside;
      const dx = b.x - a.x, dy = b.y - a.y;
      const t = dx || dy ? Math.max(0, Math.min(1, -(a.x * dx + a.y * dy) / (dx * dx + dy * dy))) : 0;
      const x = a.x + t * dx, y = a.y + t * dy, d = Math.hypot(x, y);
      if (d < best) { best = d; bx = x; by = y; }
    }
    if (inside) return {...target, distance:0, inside:true};
    return {...target, distance:best, bearing:(Math.atan2(bx, by) * 180 / Math.PI + 360) % 360, inside:false};
  }

  function refresh() {
    if (active && active.host.isConnected) { drawLaunch(active); draw(active); }
  }

  function drawLaunch({launch, target}) {
    if (!launch || !target) return;
    const fix = gps.getPlayerLocation();
    const {distance, bearing, inside} = live(target);
    const measured = Number.isFinite(fix.accuracy) && Number.isFinite(distance) && Number.isFinite(bearing);
    const heading = deviceHeading ?? fix.heading;
    const range = distance < 1000 ? Math.round(distance) + " m" : (distance / 1000).toFixed(1) + " km";
    // Just the arrow, the distance and the Compass button: the page already names the zone.
    launch.querySelector("strong").textContent = inside ? "You are here" : measured ? range : "Waiting for GPS";
    launch.querySelector("small").textContent = "";
    const arrow = launch.querySelector(".target-arrow");
    arrow.classList.toggle("inside", Boolean(inside));
    arrow.classList.toggle("no-heading", !inside && !(measured && Number.isFinite(heading)));
    arrow.firstChild.style.transform = "rotate(" + (bearing - (Number.isFinite(heading) ? heading : 0)) + "deg)";
  }

  window.addEventListener("deviceorientationabsolute", readOrientation);
  window.addEventListener("deviceorientation", readOrientation);

  function readOrientation(event) {
    if (Number.isFinite(event.webkitCompassHeading) &&
        event.webkitCompassHeading >= 0 && event.webkitCompassAccuracy !== -1) {
      deviceHeading = event.webkitCompassHeading;
    } else if (event.absolute && Number.isFinite(event.alpha)) {
      deviceHeading = 360 - event.alpha;
    } else {
      return;
    }
    refresh();
    gps.trigger("evt-compass-heading");
  }

  async function requestHeading() {
    if (typeof window.DeviceOrientationEvent?.requestPermission === "function") {
      try { await window.DeviceOrientationEvent.requestPermission(); } catch {}
    }
  }

  function render(host, target) {
    if (!host) return;
    if (!target.routable) {
      host.replaceChildren();
      if (active?.host === host) active = undefined;
      return;
    }
    if (active?.host !== host) {
      const launch = document.createElement("button");
      launch.type = "button";
      launch.className = "compass-launch";
      launch.setAttribute("aria-label", "Navigate with compass");
      launch.title = "Navigate with compass";
      // Same look as the map's place card: arrow, distance and direction.
      launch.innerHTML = '<span class="target-arrow" aria-hidden="true"><i></i></span><span class="launch-text"><strong></strong><small class="launch-sub"></small></span><span class="launch-pill">Compass</span>';
      const sheet = document.createElement("dialog");
      sheet.className = "compass-sheet";
      // Focus the sheet, not the X, on open so phones (iOS Safari) draw no focus ring beside it.
      sheet.tabIndex = -1;
      sheet.setAttribute("aria-label", "Compass");
      sheet.innerHTML = '<div class="sheet-grip"></div><header><h2></h2><button type="button" aria-label="Close compass"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18"/></svg></button></header><section class="compass-card"><canvas class="contours" aria-hidden="true"></canvas><canvas class="dial" width="400" height="400" aria-hidden="true"></canvas><strong class="compass-distance"></strong><span class="compass-direction"></span><div class="compass-modes"><button type="button">Heading up</button><button type="button">North up</button></div></section><p class="compass-note"></p><button type="button" class="compass-back"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="7.6" r=".5"/><path d="M12 11 L12 17"/></svg> Back to details</button>';
      const modes = [...sheet.querySelectorAll(".compass-modes button")];
      modes.forEach((button, i) => button.onclick = () => {
        headingUp = i === 0;
        try { localStorage.setItem("explorer-compass-mode", headingUp ? "heading" : "north"); } catch {}
        if (headingUp) requestHeading();
        refresh();
      });
      host.replaceChildren(launch, sheet);
      launch.onclick = () => { requestHeading(); sheet.showModal(); sheet.focus({preventScroll:true}); refresh(); };
      sheet.querySelector("header button").onclick = sheet.querySelector(".compass-back").onclick = () => sheet.close();
      active = {host, sheet, launch, canvas:sheet.querySelector(".dial"), status:sheet.querySelector(".compass-distance"),
        direction:sheet.querySelector(".compass-direction"), note:sheet.querySelector(".compass-note"), modes};
    }
    active.target = target;
    drawLaunch(active);
    draw(active);
  }

  function contours(sheet) {
    const layer = sheet.querySelector(".contours");
    const w = layer.clientWidth, h = layer.clientHeight;
    if (!w || !h || layer.dataset.size === w + "/" + h) return;
    layer.dataset.size = w + "/" + h;
    const scale = window.devicePixelRatio || 1;
    layer.width = Math.round(w * scale); layer.height = Math.round(h * scale);
    const ctx = layer.getContext("2d"); ctx.scale(scale,scale);
    for (const [x,y,rings,gap,a,b,c] of [[.03,.06,6,30,.6,2.1,4],[1.02,.97,7,28,3.3,.4,1.7],[.12,1.18,4,30,5.1,3.6,.9]]) {
      for (let ring = 1; ring <= rings; ring++) {
        ctx.beginPath();
        for (let k = 0; k < 48; k++) {
          const t = k * Math.PI / 24;
          const reach = gap * ring * (1 + .1*Math.sin(2*t+a) + .06*Math.sin(3*t+b) + .035*Math.sin(5*t+c+ring*.35));
          const px=x*w+Math.cos(t)*reach, py=y*h+Math.sin(t)*reach;
          if (k) ctx.lineTo(px,py); else ctx.moveTo(px,py);
        }
        ctx.closePath(); ctx.strokeStyle = ring%3 ? "#d9f0ff0f" : "#d9f0ff1e"; ctx.stroke();
      }
    }
  }

  function draw({sheet,canvas,status,direction,note,modes,target}) {
    if (!sheet.open) return;
    sheet.querySelector("h2").textContent = target.name;
    contours(sheet);
    const fix = gps.getPlayerLocation();
    const hasFix = Number.isFinite(fix.accuracy);
    const heading = deviceHeading ?? fix.heading;
    const rotating = headingUp && Number.isFinite(heading);
    const rotation = rotating ? heading : 0;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    ctx.clearRect(0, 0, 200, 200);
    const dot = (angle, radius, size, color) => {
      ctx.beginPath();
      ctx.arc(...point(angle, radius), size, 0, Math.PI * 2);
      ctx.fillStyle = color;
      ctx.fill();
    };
    ctx.beginPath();
    ctx.arc(100,100,90,0,2*Math.PI);
    ctx.strokeStyle = "#ffffff55";
    ctx.lineWidth = 2;
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const angle = i * 90 - rotation;
      ctx.beginPath();
      ctx.moveTo(...point(angle, 88));
      ctx.lineTo(...point(angle, 78));
      ctx.strokeStyle = "#ffffff99";
      ctx.stroke();
      ctx.fillStyle = "#ffc533";
      ctx.font = i === 0 ? "bold 15px sans-serif" : "500 13px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(cards[i], ...point(angle, 63));
    }
    const {distance, bearing, inside: arrived} = live(target);
    if (headingUp) {
      ctx.fillStyle = "white";
      ctx.beginPath();
      ctx.moveTo(100,20);
      ctx.lineTo(93,3);
      ctx.lineTo(107,3);
      ctx.fill();
    } else if (hasFix && Number.isFinite(bearing) && !arrived) {
      dot(bearing,90,9,"white");
      dot(bearing,90,6.5,"#ffc533");
    }
    dot(0,0,52,"white");
    if (arrived) {
      ctx.strokeStyle = "#14734a";
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(78,100);
      ctx.lineTo(94,116);
      ctx.lineTo(122,84);
      ctx.stroke();
      status.textContent = "You are here";
    } else if (!hasFix || !Number.isFinite(distance) || !Number.isFinite(bearing)) {
      status.textContent = "Waiting for GPS";
    } else {
      const aim = headingUp ? bearing - rotation : heading;
      if (Number.isFinite(aim)) {
        ctx.save();
        ctx.translate(100,100);
        ctx.rotate(aim * Math.PI / 180);
        ctx.fillStyle = compassBlue;
        ctx.beginPath();
        ctx.moveTo(0,-42);
        ctx.lineTo(26,28);
        ctx.lineTo(0,14);
        ctx.lineTo(-26,28);
        ctx.closePath();
        ctx.fill();
        ctx.lineJoin = "round"; ctx.lineWidth = 3; ctx.strokeStyle = compassBlue; ctx.stroke();
        ctx.restore();
      }
      const step = distance < 100 ? 1 : 10;
      status.textContent = distance < 1000 ? Math.round(distance/step)*step + " m" : (distance/1000).toFixed(distance < 10000 ? 1 : 0) + " km";
    }
    const navigating = !arrived && hasFix && Number.isFinite(bearing) && Number.isFinite(distance);
    const degrees = (bearing % 360 + 360) % 360;
    const word = ["N","NE","E","SE","S","SW","W","NW"][Math.round(degrees/45)%8];
    direction.textContent = navigating ? "Head " + word + " (" + Math.round(degrees) + "°)" : "";
    note.textContent = arrived ? "" : !navigating ? "The arrow appears once your position is known." :
      !Number.isFinite(heading) ? "Waiting for heading. Start walking or allow compass access. Until then north is up." :
      distance <= Math.max(fix.accuracy,5) ? "You are within GPS accuracy (±" + Math.round(fix.accuracy) + " m). Look around." :
      headingUp ? "Turn until the arrow points straight ahead, then walk." : "Turn until the arrow points at the gold dot, then walk.";
    modes.forEach((button,i) => button.setAttribute("aria-pressed", String(headingUp === (i === 0))));

  }

  window.addEventListener("resize", refresh);
  gps.on("evt-compass-heading", () => { if (active && active.host.isConnected) drawLaunch(active); document.dispatchEvent(new Event("explorer-heading")); });
  gps.on("evt-gps-fix", () => { refresh(); document.dispatchEvent(new Event("explorer-gps-fix")); });
  return {render, requestHeading, setZone, live, heading: () => deviceHeading ?? gps.getPlayerLocation().heading};
});
