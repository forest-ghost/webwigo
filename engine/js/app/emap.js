/*
    Copyright (C) 2019 Nicolas Bertin

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

define([
  "leaflet",
  "app/zonepins",
  "app/fleetmap",
  "lib/m_compass",
  "lib/m_gps",
  "custombutton",
  "lib/m_map",
  "lib/m_gui",
  "lib/m_wig",
  "app/app0"
], function(L, ZonePins, createFleetMap, compass, gps, custombutton, mMAP, mGUI, mWIG, App) {

  const mapBlue = getComputedStyle(document.documentElement).getPropertyValue("--webwigo-blue").trim()
  var map    = undefined
  var player = undefined
  var selected
  var card
  var tag
  // Arriving at a zone (the engine says you are inside): a short buzz, if on,
  // and a note at the top of the map. Display only; the cartridge decides the rest.
  var insideBefore = null
  var buzzOn = true
  try { buzzOn = localStorage.getItem("explorer-arrival-buzz") !== "off" } catch (error) {}
  $(function() {
    const button = $("#id-arrival-buzz")
    button.attr("aria-pressed", String(buzzOn)).on("click", function(event) {
      event.stopPropagation()
      buzzOn = !buzzOn
      button.attr("aria-pressed", String(buzzOn))
      try { localStorage.setItem("explorer-arrival-buzz", buzzOn ? "on" : "off") } catch (error) {}
    })
  })
  function noteArrivals(zoneList) {
    const now = new Set(zoneList.filter(z => z.inside && zones[z.idx]).map(z => z.idx))
    const arrived = insideBefore ? [...now].filter(id => !insideBefore.has(id)) : []
    insideBefore = now
    if (!arrived.length) return
    if (buzzOn) navigator.vibrate?.([120, 80, 120])
    const name = catalog.get(arrived[0])?.name || "a zone"
    let note = map.getContainer().querySelector(".arrival-note")
    if (!note) {
      note = document.createElement("div")
      note.className = "arrival-note"
      note.setAttribute("role", "status")
      map.getContainer().append(note)
    }
    note.textContent = "Arrived at " + name
    note.hidden = false
    clearTimeout(note.timer)
    note.timer = setTimeout(() => { note.hidden = true }, 4000)
  }
  // The "Pick a place on the map" tip goes for good once dismissed or once a place is picked.
  var tipDone = false
  try { tipDone = localStorage.getItem("explorer-pick-tip") === "done" } catch (error) {}
  function finishTip() {
    tipDone = true
    try { localStorage.setItem("explorer-pick-tip", "done") } catch (error) {}
  }
  var route
  var accuracyRing
  var catalog = new Map()
  var zones  = []
  var markers = new Map()
  var refreshSkinPins
  var basemap

  // WebKit can report two taps as unrelated clicks. Leaflet can also turn
  // quick taps far apart into a double click. Match nearby touch points
  // ourselves and leave mouse double clicks (including Shift) to Leaflet.
  function enableDoubleTap(map) {
    const surface = map.getContainer()
    let down, previous
    function reset() { down = previous = null }
    map.on("dragstart zoomstart", reset)
    surface.addEventListener("pointercancel", reset)
    surface.addEventListener("pointerdown", event => {
      if (event.pointerType !== "touch") {
        map.doubleClickZoom.enable()
        return reset()
      }
      map.doubleClickZoom.disable()
      // Controls, markers, zone shapes and multi-finger gestures own their taps.
      if (!event.isPrimary || event.target !== surface) return reset()
      down = event
    })
    surface.addEventListener("pointerup", event => {
      if (!down || down.pointerId !== event.pointerId || event.timeStamp - down.timeStamp > 350 ||
          Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) > 12) return reset()
      down = null
      const point = map.mouseEventToContainerPoint(event)
      if (previous && event.timeStamp - previous.time <= 350 && point.distanceTo(previous.point) <= 28) {
        reset()
        if (map.getZoom() < map.getMaxZoom()) map.setZoomAround(point, map.getZoom() + 1)
      } else {
        previous = {time:event.timeStamp, point}
      }
    })
  }

  function _mapCreate(div, loc) {
    map = L.map(div, {
      zoomControl: false,
      minZoom    : 2,
      maxZoom    : 18,
    })
    map.setView(loc, 2)
    map.setMaxBounds([[-85, -190], [+85, +190]])
    enableDoubleTap(map)

    basemap = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxNativeZoom:18, maxZoom:20,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    })
    var basemapEnabled = true
    try {
      basemapEnabled = localStorage.getItem("webwigo-basemap") !== "off"
    } catch (error) {
      // Storage can be disabled in a browser profile.
    }
    let playing = false
    function syncBasemap() {
      if (playing && basemapEnabled) basemap.addTo(map)
      else basemap.remove()
    }
    gps.on("evt-gps-playing", enabled => {
      playing = enabled
      syncBasemap()
    })
    function toggleBasemap() {
      basemapEnabled = !basemapEnabled
      $("#id-tab-btn-basemap").attr("aria-pressed", basemapEnabled)
      layers.setAttribute("aria-pressed",String(basemapEnabled))
      syncBasemap()
      try {
        localStorage.setItem("webwigo-basemap", basemapEnabled ? "on" : "off")
      } catch (error) {
        // The setting still applies to this tab.
      }
    }
    $("#id-tab-btn-basemap").attr("aria-pressed",basemapEnabled).on("click",toggleBasemap)
    const controls = document.createElement("div")
    controls.className = "adventure-map-controls"
    map.getContainer().append(controls)
    L.DomEvent.disableClickPropagation(controls)
    function mapAction(label, icon, action) {
      const button = document.createElement("button")
      button.type = "button"
      button.title = label
      button.setAttribute("aria-label",label)
      button.innerHTML = icon
      button.onclick = action
      controls.append(button)
      return button
    }
    const layers = mapAction("Map type: toggle street map", '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 L21 8 L12 13 L3 8 Z M3 12.5 L12 17.5 L21 12.5 M3 17 L12 22 L21 17"/></svg>', toggleBasemap)
    layers.setAttribute("aria-pressed",String(basemapEnabled))
    const zoom = document.createElement("div")
    zoom.className = "map-zoom"
    controls.append(zoom)
    for (const [label, path, step] of [["Zoom in","M12 5 L12 19 M5 12 L19 12",1],["Zoom out","M5 12 L19 12",-1]]) {
      const button = mapAction(label,'<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="'+path+'"/></svg>', () => map.setZoom(map.getZoom() + step))
      zoom.append(button)
    }
    // Grey out + at the closest zoom and - at the farthest, as map apps do.
    const [zoomIn, zoomOut] = zoom.children
    function syncZoomButtons() {
      const level = map.getZoom()
      zoomIn.disabled = level >= map.getMaxZoom()
      zoomOut.disabled = level <= map.getMinZoom()
    }
    map.on("zoomend zoomlevelschange layeradd layerremove", syncZoomButtons)
    syncZoomButtons()
    const locate = mapAction("Center on my location",'<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2.2"/><path d="M12 2 L12 5 M12 19 L12 22 M2 12 L5 12 M19 12 L22 12"/></svg>', () => {
      if (Number.isFinite(gps.getPlayerLocation().accuracy)) map.closePopup().setView(player.getLatLng(),16)
    })
    locate.classList.add("map-locate")
    // On desktop the player panel floats over the map; keep the map buttons
    // just left of it whenever it would cover them.
    function keepClearOfPanel() {
      controls.style.right = ""
      const panel = document.querySelector(".emulator-dialog")
      if (!panel || !panel.offsetWidth || window.matchMedia("(max-width: 700px)").matches) return
      const frame = map.getContainer().getBoundingClientRect()
      const rect = panel.getBoundingClientRect()
      const own = controls.getBoundingClientRect()
      if (rect.width >= frame.width - 4) return
      const covers = rect.left < own.right && rect.right > own.left && rect.top < own.bottom && rect.bottom > own.top
      if (covers) controls.style.right = Math.max(12, frame.right - rect.left + 12) + "px"
    }
    let watchedPanel = null
    const panelWatch = new MutationObserver(keepClearOfPanel)
    const panelSize = new ResizeObserver(keepClearOfPanel)
    function watchPanel() {
      const panel = document.querySelector(".emulator-dialog")
      if (panel && panel !== watchedPanel) {
        watchedPanel = panel
        panelWatch.observe(panel, { attributes: true, attributeFilter: ["style", "class", "hidden"] })
        panelSize.observe(panel)
      }
      keepClearOfPanel()
    }
    new MutationObserver(watchPanel).observe(document.body, { childList: true })
    window.addEventListener("resize", keepClearOfPanel)
    watchPanel()

    L.control.scale({
      position: "bottomleft",
      maxWidth: 200
    }).addTo(map)

    player = L.marker(loc, {
      title: "Your location", interactive: true, keyboard: false, zIndexOffset: 1000, opacity: 0,
      icon: L.divIcon({className: "adventure-location", iconSize: [18,18], iconAnchor: [9,9]})
    }).addTo(map)
    accuracyRing = L.circle(loc, {interactive: false, stroke: false, fillColor: mapBlue, fillOpacity: .16})
    function drawFix() {
      const fix = gps.getPlayerLocation()
      const valid = Number.isFinite(fix.accuracy)
      player.setOpacity(valid ? 1 : 0)
      if (valid) accuracyRing.setLatLng(fix).setRadius(fix.accuracy).addTo(map).bringToBack()
      else accuracyRing.remove()
      drawTarget()
      updateCard()
    }
    // Only the sandbox menu opts into simulated movement.
    if (document.getElementById("id-gps-override"))
      require(["app/gps-override"], bind => bind(map, player, gps))
    gps.on("evt-gps-fix", drawFix)
    gps.on("evt-compass-heading", updateCard)
    card = document.createElement("div")
    card.className = "map-target-card"
    card.hidden = true
    card.innerHTML = '<button class="target-open" type="button"><span class="target-arrow" aria-hidden="true"><i></i></span><span><strong></strong><small></small></span></button><button class="target-info" type="button" aria-label="See details"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="7.6" r=".5"/><path d="M12 11 L12 17"/></svg></button><button class="target-clear" type="button" aria-label="Clear selected place"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 6 L18 18 M18 6 L6 18"/></svg></button>'
    map.getContainer().append(card)
    // Tapping bare map lets go of the picked place.
    map.on("click", () => {
      if (selected == null) return
      select(null)
    })
    // A zone opened from the Locations list is picked on the map as well.
    $(document).on("webwigo-zone-shown", (event, id) => { if (markers.has(id) && selected !== id) select(id) })
    const layout = () => {
      const container = map.getContainer()
      container.style.setProperty("--map-place-height", card.hidden ? "0px" : card.offsetHeight + 10 + "px")
    }
    new ResizeObserver(layout).observe(card)
    L.DomEvent.disableClickPropagation(card)
    card.querySelector(".target-open").onclick = openDetails
    card.querySelector(".target-info").onclick = openDetails
    card.querySelector(".target-clear").onclick = () => {
      if (selected == null) { finishTip(); updateCard() }
      else select(null)
    }
    drawFix()
  }

  function updateCard() {
    let target = catalog.get(selected)
    // A picked place opens its own page; the card is only the first tip.
    card.hidden = Boolean(target) || tipDone || !document.querySelector("#menu-left.cartridge-running")
    card.querySelector(".target-clear").setAttribute("aria-label", target ? "Clear selected place" : "Hide tip")
    card.classList.toggle("no-selection", !target)
    card.querySelector(".target-open").disabled = !target
    if (!target) {
      card.querySelector("strong").textContent = "Pick a place on the map"
      card.querySelector("small").textContent = "Tap a zone or pin to see how far it is."
      return
    }
    card.querySelector("strong").textContent = target.name
    target = compass.live(target)
    const fix = gps.getPlayerLocation()
    const measured = Number.isFinite(fix.accuracy) && Number.isFinite(target.distance) && Number.isFinite(target.bearing)
    const direction = ["N","NE","E","SE","S","SW","W","NW"][Math.round(((target.bearing % 360 + 360) % 360) / 45) % 8]
    const range = target.distance < 1000 ? Math.round(target.distance) + " m" : (target.distance / 1000).toFixed(1) + " km"
    card.querySelector("small").textContent = target.inside ? "You are here" : measured ? range + " " + direction : "Waiting for GPS"
    const arrow = card.querySelector(".target-arrow")
    const heading = compass.heading()
    arrow.hidden = !target.inside && !(measured && Number.isFinite(heading))
    arrow.classList.toggle("inside", Boolean(target.inside))
    arrow.firstChild.style.transform = "rotate(" + (target.bearing - heading) + "deg)"
  }

  function openDetails() {
    if (!markers.has(selected)) return
    map.closePopup()
    mGUI.NavigateTo(selected)
  }

  function paint(id) {
    const marker = markers.get(id)
    if (!marker) return
    const inside = Boolean(catalog.get(id)?.inside)
    const picked = id === selected
    const zone = Boolean(zones[id])
    const style = zone && window.skinTrails.style(marker.options.title)
    const state = [inside,picked,zone,style].join("/")
    if (marker.paintState === state) return
    marker.paintState = state
    marker.setIcon(style ? window.skinTrails.icon(style,picked) : ZonePins.icon(zone, inside, picked)).setZIndexOffset(picked ? 500 : 0)
    refreshSkinPins?.()
    if (zone) zones[id].setStyle({stroke:!style, fill:!style, color:picked && inside ? "#14734a" : mapBlue, fillColor:picked && inside ? "#14734a" : mapBlue, weight:picked ? 4 : 2, fillOpacity:picked ? .3 : .22})
  }

  // The place you are heading to: a dotted line from you and a name tag that opens its page.
  function drawTarget() {
    const marker = markers.get(selected), target = compass.live(catalog.get(selected))
    if (!marker) { tag?.remove(); route?.remove(); return }
    if (!tag) {
      tag = L.marker(marker.getLatLng(), {keyboard:false, zIndexOffset:900, icon:L.divIcon({className:"target-tag-pin", iconSize:null,
        html:'<button class="target-tag" type="button"><b></b><span></span></button>'})})
      tag.on("add", () => {
        const button = tag.getElement().querySelector("button")
        L.DomEvent.disableClickPropagation(tag.getElement())
        button.onclick = openDetails
        fillTag()
      })
    }
    tag.getElement()?.style.setProperty("--tag-lift", marker.options.icon.options.iconAnchor[1] + 6 + "px")
    tag.setLatLng(marker.getLatLng()).addTo(map)
    fillTag()
    const fix = gps.getPlayerLocation()
    if (target?.inside || !Number.isFinite(fix.accuracy)) { route?.remove(); return }
    route = route || L.polyline([], {interactive:false, color:mapBlue, weight:4, opacity:.9, dashArray:"1 9", lineCap:"round"})
    route.setLatLngs([player.getLatLng(), marker.getLatLng()]).addTo(map)
    route.bringToBack()
  }

  function fillTag() {
    const element = tag?.getElement()
    const marker = markers.get(selected)
    if (!element || !marker) return
    const target = compass.live(catalog.get(selected))
    const fix = gps.getPlayerLocation()
    const button = element.querySelector("button")
    element.style.setProperty("--tag-lift", marker.options.icon.options.iconAnchor[1] + 6 + "px")
    button.classList.toggle("inside", Boolean(target?.inside))
    button.querySelector("b").textContent = marker.options.title
    const range = !target || !Number.isFinite(target.distance) || !Number.isFinite(fix.accuracy) ? "" :
      target.distance < 1000 ? Math.round(target.distance) + " m" : (target.distance / 1000).toFixed(1) + " km"
    button.querySelector("span").textContent = target?.inside ? "You are here" : range
    button.setAttribute("aria-label", "Open " + marker.options.title + (zones[selected] ? " zone page" : " details"))
  }

  function select(id) {
    const previous = selected
    selected = id
    paint(previous)
    paint(selected)
    updateCard()
    drawTarget()
    map.closePopup()
    if (id == null) return
    finishTip()
    compass.requestHeading()
    map.panInside(markers.get(id).getLatLng(), {paddingTopLeft:[110,150], paddingBottomRight:[110,(document.querySelector(".mobile-category-bar")?.offsetHeight || 0) + 40]})
  }

  // Tapping a pin or a zone picks it and opens its page in one go.
  function pick(id, event) {
    if (event?.originalEvent) L.DomEvent.stopPropagation(event.originalEvent)
    if (window.orbitGuard.select(markers.get(id)?.options.title)) return
    if (window.roundup.select(markers.get(id)?.options.title)) return
    select(id)
    openDetails()
  }

  function place(id, name, position) {
    let marker = markers.get(id)
    if (!marker) {
      marker = L.marker(position, {title:name, alt:name, icon:ZonePins.icon(Boolean(zones[id]),false,false)})
        .on("click", event => pick(id, event)).addTo(map)
      markers.set(id,marker)
    } else {
      marker.setLatLng(position)
      marker.options.title = name
    }
    paint(id)
    marker.getElement().setAttribute("aria-label",name)
    marker.getElement().title = name
    window.skinTrails.refresh()
    if (selected === id) drawTarget()
  }

  function removePlace(id) {
    if (selected === id) select(null)
    markers.get(id)?.remove()
    markers.delete(id)
    refreshSkinPins?.()
    window.skinTrails.refresh()
  }

  var ViewEMap = Backbone.View.extend({
    initialize: function() {
      var origin = { lat: 0, lng: 0 }

      _mapCreate($("#id-emap")[0], origin)
      window.skinTrails.attach(L,map,player,markers,paint)
      refreshSkinPins = skinDisplay.bind(player,markers,mWIG,mMAP)
      const fleetMap = createFleetMap(map, () => {})

      mMAP.Create()
      mMAP.setPlayerLocation(origin)
      if (gps.isOverride()) gps.movePin(origin, true)

      // fullpage plugin event: redraw map when section1 (= map) is loaded
      this.listenTo(App, "evt-app-on-section-loaded", function(anchor, index) {
        if (index == 1)
          map.invalidateSize()
      })

      // fullpage plugin event: redraw map when window is resized
      this.listenTo(App, "evt-app-on-window-resize", function() {
        map.invalidateSize()
      })

      this.listenTo(mMAP, "evt-map-set-player-location", function(loc) {
        player.setLatLng(loc)
      })

      // mMAP.Setup(location) event
      this.listenTo(mMAP, "evt-map-start", function(loc) {
        // Closer in under GPS override, so the faked spot and the starting zone read as separate places.
        map.setView(loc, gps.isOverride() ? 18 : 16, { animate: false })
      })

      this.listenTo(mWIG, "evt-wig-refresh-objects", function(objects) {
        catalog = new Map([...objects.zones, ...objects.items].map(target => [target.idx,target]))
        noteArrivals(objects.zones || [])
        for (const item of objects.items) {
          if (item.routable && item.location) {
            // The photo zone already supplies the moving pin. Keep its character in You see.
            if (window.skinTrails.style(item.name + " - Photo zone").startsWith("wild:")) removePlace(item.idx)
            else place(item.idx,item.name,item.location)
          }
        }
        for (const id of markers.keys()) {
          if (zones[id]) paint(id)
          else if (!catalog.get(id)?.routable || !catalog.get(id).location) removePlace(id)
        }
        drawTarget()
        updateCard()
      })

      this.listenTo(mMAP, "evt-map-reset", function() {
        fleetMap.reset()
        select(null)
        insideBefore = null
        for (const id of markers.keys()) removePlace(id)
        catalog.clear()
        card.hidden = true
        for(var i = 0 ; i < zones.length ; i++) {
          var zone = zones[i]
          if (zone && map.hasLayer(zone))
            map.removeLayer(zone)
          zones[i] = null
        }
      })

      // mMAP.RefreshZone(zone) event (insert a zone)
      this.listenTo(mMAP, "evt-map-insert-zone", function(zone) {
        var id = zone.idx

        compass.setZone(id, zone.points)
        if (!zone.points.length) { fleetMap.removed(zone); removePlace(id); zones[id]?.remove(); return }
        if (!zones[id]) zones[id] = L.polygon([], {bubblingMouseEvents:false}).on("click", event => pick(id, event))
        const polygon = zones[id].setLatLngs(zone.points).addTo(map)
        // A walking grid is centered on its circular boundary.
        fleetMap.inserted(zone.points.length === 48
          ? {...zone, center: zone.center ?? polygon.getBounds().getCenter()} : zone, polygon)
        place(id, zone.name, /^(wild|orbit):/.test(window.skinTrails.style(zone.name)) ? polygon.getBounds().getCenter() : ZonePins.anchorFor(map, polygon.getLatLngs()[0],zone.center))

      })

      // mMAP.RefreshZone(zone) event (remove a zone)
      this.listenTo(mMAP, "evt-map-remove-zone", function(zone) {
        var id = zone.idx
        fleetMap.removed(zone)
        compass.setZone(id, null)
        if (zones[id] && map.hasLayer(zones[id]))
          map.removeLayer(zones[id])
        removePlace(id)
        zones[id] = null
      })
    },
  })

  // singleton
  var _instance;
  return function getViewEMap() {
    return (_instance = (_instance || new ViewEMap()))
  }
});
