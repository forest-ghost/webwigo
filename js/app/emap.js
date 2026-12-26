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
  "awesomemarkers",
  "custombutton",
  "lib/m_map",
  "lib/m_rdr",
  "app/app0",
  "app/prefs",
  "app/zonepins",
  "app/startpoint",
  "app/fleetmap"
], function(L, AwesomeMarkers, custombutton, mMAP, mRDR, App, prefs, ZonePins, setupStartPoint, createFleetMap) {

  var focusedZone, visibleZones = new Map()
  var map    = undefined
  var player = undefined
  var zones  = []
  var testTarget
  var showTestTarget = true
  var mapStarted = false, centreAfterPoster = false
  var pins   = undefined
  var basemap

  // Zones the cartridge shows are blue; hidden ones a builder chose to see are red.
  var ZONE_BLUE = "#1a6ee0"  // --webwigo-blue in css/styles.css
  var ZONE_RED  = "red"

  // A zone's pin opens its details, as Locations would. A zone that
  // Locations does not list (a hidden one) just shows its name.
  function _openZone(entry) {
    if (!entry.hidden) {
      focusedZone = entry.idx
      map.viewport.refresh()
    }
    var result = { opened: false }
    $(document).trigger("webwigo-open-zone", [entry.idx, result])
    if (result.opened)
      return
    var label = document.createElement("span")
    label.textContent = entry.name + (entry.hidden ? " (hidden)" : "")
    L.popup().setLatLng(entry.anchor).setContent(label).openOn(map)
  }

  function _mapOnPlayerMoveEnd(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  function _mapOnPlayerMove(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  // Phones show far less ground, so they start and recentre at the sharpest street map level.
  var compactScreen = window.webwigoCompactScreen
  function _closeZoom() {
    return compactScreen.matches ? 19 : 16
  }

  // Leaflet fills the whole frame, including the area behind the panels.
  // Measure at click time so resizing or closing the console also works.
  function visibleMapArea() {
    var frame = map.getContainer().getBoundingClientRect()
    var right = frame.right, bottom = frame.bottom
    var panel = document.getElementById("emulator-panel")
    var debug = document.getElementById("id-debug-panel")
    if (debug && debug.offsetHeight)
      bottom = Math.min(bottom, debug.getBoundingClientRect().top)
    if (panel && panel.offsetHeight && panel.offsetWidth) {
      var rect = panel.getBoundingClientRect()
      if (rect.top < bottom && rect.bottom > frame.top && rect.left < right) {
        // Use the larger clear rectangle. A collapsed Sheet leaves the
        // entire width above it available, a tall window leaves the left.
        var above = Math.max(0, rect.top - frame.top) * frame.width
        var beside = Math.max(0, rect.left - frame.left) * (bottom - frame.top)
        if (beside > above) right = rect.left
        else if (above > 0) bottom = rect.top
      }
    }
    return { left: frame.left, top: frame.top, right: right, bottom: bottom,
      width: right - frame.left, height: bottom - frame.top }
  }

  function centerInView(location, zoom, animate) {
    map.viewport.pause()
    var room = map.viewport.measure() || visibleMapArea()
    map.closePopup()
    if (zoom != null)
      map.setView(location, zoom, { animate: false })
    var pin = map.latLngToContainerPoint(location)
    var offset = pin.subtract([room.left - map.getContainer().getBoundingClientRect().left + room.width / 2, room.top - map.getContainer().getBoundingClientRect().top + room.height / 2])
    if (Math.abs(offset.x) > 0.5 || Math.abs(offset.y) > 0.5)
      map.panBy(offset, { animate: animate, duration: 0.36 })
    return room
  }

  // On a phone held sideways the game is a column over the right of the
  // map, so "the centre" is the middle of the part that still shows.
  function clearOfColumn() {
    var panel = document.querySelector(".emulator-dialog")
    if (!document.documentElement.hasAttribute("data-short-window") || !panel || !panel.offsetWidth)
      return
    var frame = map.getContainer().getBoundingClientRect()
    var covered = Math.max(0, frame.right - panel.getBoundingClientRect().left)
    var pin = map.latLngToContainerPoint(player.getLatLng())
    var wanted = (frame.width - covered) / 2
    if (covered && Math.abs(pin.x - wanted) > 1)
      map.panBy([pin.x - wanted, 0], { animate: false })
  }
  // Frame the host's reference and the simulated player in the usable map.
  // Never move the player or add the reference to the game's zone list.
  function fitTestTarget() {
    var bounds = testTarget.getBounds().extend(player.getLatLng())
    var frame = map.getContainer().getBoundingClientRect()
    var panel = document.querySelector(".emulator-dialog")
    var right = 0, bottom = 0
    if (panel && panel.offsetWidth) {
      var rect = panel.getBoundingClientRect()
      if (rect.width >= frame.width - 4 && rect.top - frame.top > 140)
        bottom = Math.max(0, frame.bottom - rect.top)
      else if (rect.right >= frame.right - 24 && rect.left - frame.left > 160)
        right = Math.max(0, frame.right - rect.left)
    }
    map.fitBounds(bounds, { paddingTopLeft: [64, 64], paddingBottomRight: [right + 64, bottom + 40],
      maxZoom: 19, animate: false })
  }
  function _mapCreate(div, loc) {
    map = L.map(div, {
      minZoom    : 2,
      maxZoom    : 20,
    })
    // Every screen opens fully zoomed out on the whole world. Loading a
    // cartridge then zooms in close on its starting point (evt-map-start).
    map.setView(loc, map.getMinZoom())
    map.setMaxBounds([[-85, -190], [+85, +190]])

    basemap = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      // Identify the site to OpenStreetMap without sending page paths or queries.
      referrerPolicy: 'strict-origin',
      // The street map stops at 19; closer levels enlarge those tiles.
      maxNativeZoom: 19,
      maxZoom: 20,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    })
    var basemapEnabled = prefs.get("webwigo-basemap") !== "off"
    if (basemapEnabled)
      basemap.addTo(map)
    $("#id-tab-btn-basemap").attr("aria-pressed", basemapEnabled).on("click", function(event) {
      event.stopPropagation()
      basemapEnabled = !basemapEnabled
      $(this).attr("aria-pressed", basemapEnabled)
      if (basemapEnabled)
        basemap.addTo(map)
      else
        map.removeLayer(basemap)
      prefs.set("webwigo-basemap", basemapEnabled ? "on" : "off")
    })
    var hiddenZones = $("#id-tab-btn-hidden-zones")
    mRDR.on("evt-gwx-loaded", function(reader) {
      var supported = reader.canSeeHiddenZones() && !mRDR.isRemote()
      hiddenZones.prop("disabled", !supported)
        .attr("title", supported ? null : mRDR.isRemote() ? "Hidden zones require a local source file" : "Hidden zones are unavailable for compiled GWC cartridges")
      if (!supported) {
        hiddenZones.attr("aria-pressed", "false")
        mMAP.showHiddenZones(false)
      }
    })
    hiddenZones.on("click", function(event) {
      event.stopPropagation()
      var enabled = this.getAttribute("aria-pressed") !== "true"
      this.setAttribute("aria-pressed", enabled)
      mMAP.showHiddenZones(enabled)
    })

    L.control.custombutton({
      title: "Center on player",
      icon: "fa fa-crosshairs fa-lg",
      callback: function() {
        centreAfterPoster = false
        map.viewport.locate(_closeZoom())
      }
    }).addTo(map)

    $(document).on("webwigo-short-window", function() { setTimeout(clearOfColumn, 0) })

    L.control.custombutton({
      title: "Fit zones on map",
      icon: "fa fa-arrows-alt fa-lg",
      callback: function() {
        var bounds = L.latLngBounds([])
        if (testTarget && map.hasLayer(testTarget))
          bounds.extend(testTarget.getBounds()).extend(player.getLatLng())
        zones.forEach(function(zone) {
          if (zone && map.hasLayer(zone) && zone.getBounds().isValid())
            bounds.extend(zone.getBounds())
        })
        if (!bounds.isValid()) {
          L.popup().setLatLng(map.getCenter()).setContent("No zones are shown on the map yet.").openOn(map)
          return
        }
        map.closePopup()
        map.viewport.pause()
        map.viewport.fit(bounds,17)
      }
    }).addTo(map)

    // Desktop keeps the buttons on the right edge of the map. When the game
    // covers that spot they sit just left of it instead.
    var placing = false
    var watchedPanel
    function placeControls() {
      placing = false
      var corner = map.getContainer().querySelector(".leaflet-top.leaflet-left")
      var panel = document.querySelector(".emulator-dialog")
      var shift = 0
      if (panel && panel !== watchedPanel && window.MutationObserver) {
        watchedPanel = panel
        new MutationObserver(queuePlaceControls).observe(panel, { attributes: true, attributeFilter: ["style", "class"] })
      }
      if (corner && panel && panel.offsetWidth && !compactScreen.matches) {
        var frame = map.getContainer().getBoundingClientRect()
        var rect = panel.getBoundingClientRect()
        // The buttons are high beside the Emulator window and low beside the
        // sheet column (css/styles.css), so compare with where they are now.
        var spot = corner.getBoundingClientRect()
        var covers = rect.right > frame.right - 64 && rect.left < frame.right &&
          rect.bottom > spot.top - 12 && rect.top < spot.bottom + 12
        if (covers && rect.left - frame.left > 120)
          shift = Math.round(frame.right - rect.left)
      }
      map.getContainer().style.setProperty("--webwigo-map-controls-right", shift + "px")
      document.documentElement.classList.toggle("webwigo-controls-shifted", shift > 0)
    }
    function queuePlaceControls() {
      if (placing)
        return
      placing = true
      requestAnimationFrame(placeControls)
    }
    new ResizeObserver(queuePlaceControls).observe(map.getContainer().querySelector(".leaflet-top.leaflet-left"))
    $(window).on("resize", queuePlaceControls)
    $(document).on("webwigo-mobile-layout", queuePlaceControls)
    $(document).on("dialogopen dialogclose dialogdrag dialogresize dialogdragstop dialogresizestop", queuePlaceControls)
    queuePlaceControls()

    L.control.scale({
      position: "bottomleft",
      maxWidth: 200
    }).addTo(map)

    // player
    player = L.marker(loc, {
      title       : "Player",
      draggable   : true,
      zIndexOffset: 1000,
      // A green drop with a white border and the walker inside; the tip of
      // the drop is the player's position. The picture is taller than the
      // marker, with room above for the pin to lift while it is dragged, so
      // nothing is drawn outside the picture and its top is never cut off.
      icon        : L.divIcon({
        className : "player-pin",
        iconSize  : [48, 50],
        iconAnchor: [24, 43.6],
        html      : '<svg viewBox="-22 -56 44 78" width="48" height="85.09" aria-hidden="true" focusable="false">' +
          '<ellipse cy="1.5" rx="7" ry="2.4" fill="#0004"/>' +
          '<g class="player-body"><path d="M0,-34a13,13 0 0 0 -13,13c0,9.5 13,21 13,21s13,-11.5 13,-21a13,13 0 0 0 -13,-13z" fill="#58c043" stroke="#fff" stroke-width="2.4"/>' +
          '<circle cy="-25" r="3.2" fill="#fff"/><path d="M-5.5,-14.5c0,-4 2.5,-6 5.5,-6s5.5,2 5.5,6z" fill="#fff"/></g></svg>'
      })
    })
    map.viewport = window.attachMapViewport(L, map, player, {
      initial: "free",
      ready: () => mapStarted,
      target: () => visibleZones.get(focusedZone)?.anchor,
      bounds() {
        const b = L.latLngBounds([])
        for (const entry of visibleZones.values())
          if (map.hasLayer(entry.polygon)) b.extend(entry.polygon.getBounds())
        return b
      }
    })
    setupStartPoint(L, map, player, () => map.viewport.measure() || visibleMapArea(), centerInView)
    pins = ZonePins(map, { open: _openZone, player: function() { return player.getLatLng() } })
    player.on("move", function() { pins.playerMoved() })

    player.on("dragend", _mapOnPlayerMoveEnd)
    // The pin lifts off the map while it is carried (css/polish.css).
    player.on("dragstart", function() { player.getElement().classList.add("player-lifted") })
    player.on("dragend", function() { player.getElement().classList.remove("player-lifted") })
    player.on("drag"   , _.throttle(_mapOnPlayerMove, 500))
    map.on("dragstart boxzoomstart", () => { centreAfterPoster = false })
    player.addTo(map)

    // Leaflet drops the title while a tooltip is bound, so name the marker itself.
    player.getElement().setAttribute("aria-label", "Player")

    // First-visit tip, switched by app/start.
    $(document).on("webwigo-player-tip", function(event, on) {
      if (!on)
        player.unbindTooltip()
      else if (!player.getTooltip())
        player.bindTooltip("Drag me to walk around", { permanent: true, direction: "top", offset: [0, -40], className: "player-tip" })
    })
    player.on("dragstart", function() { player.unbindTooltip() })
  }

  var ViewEMap = Backbone.View.extend({
    setTestTarget: function(target, toggleLabel) {
      if (testTarget) testTarget.remove()
      testTarget = null
      showTestTarget = true
      var hiddenZones = $("#id-tab-btn-hidden-zones").removeClass("embed-hidden")
      $("#id-test-target-toggle").remove()
      if (!target) return
      var label = document.createElement("span")
      label.textContent = typeof target.label === "string" ? target.label : "Test target"
      testTarget = L.circle([target.lat, target.lng], {
        radius: target.radius, interactive: false, color: "#b94607", dashArray: "7 5",
        weight: 3, fillColor: "#ffac38", fillOpacity: 0.18, className: "test-target"
      }).bindTooltip(label, { permanent: true, direction: "top", offset: [0, -10],
        opacity: 1, className: "test-target-label" })

      // Reuse the disabled menu slot, never its hidden-zone handler. Keeping
      // both buttons in one row lets the mobile menu move them together.
      if (typeof toggleLabel === "string" && toggleLabel && hiddenZones.prop("disabled")) {
        var toggle = hiddenZones.clone(false).attr({ id: "id-test-target-toggle", "aria-pressed": "true" })
          .removeAttr("title").prop("disabled", false)
        toggle.children("span").first().text(toggleLabel)
        toggle.on("keydown", function(event) {
          // Keep the dropdown from swallowing native Space activation.
          if (event.key === " ") event.stopPropagation()
        })
        toggle.on("click", function(event) {
          event.stopPropagation()
          showTestTarget = !showTestTarget
          this.setAttribute("aria-pressed", showTestTarget)
          if (showTestTarget && mapStarted) {
            map.closePopup()
            testTarget.addTo(map)
            fitTestTarget()
          } else {
            testTarget.remove()
          }
        })
        hiddenZones.addClass("embed-hidden").after(toggle)
      }
    },
    initialize: function() {
      var origin = { lat: 0, lng: 0 }

      _mapCreate($("#id-emap")[0], origin)

      mMAP.setPlayerLocation(origin)

      // fullpage plugin event: redraw map when section1 (= map) is loaded
      this.listenTo(App, "evt-app-on-section-loaded", function(anchor, index) {
        if (index == 1)
          map.invalidateSize()
      })

      // fullpage plugin event: redraw map when window is resized
      this.listenTo(App, "evt-app-on-window-resize", function() {
        map.invalidateSize()
        liftPinAboveStartCard()
      })

      // On a phone the welcome card covers the middle of the map, so the map
      // is nudged until the green pin stands just above the card.
      function liftPinAboveStartCard() {
        var card = document.getElementById("id-start-card")
        if (!card || card.hidden || !compactScreen.matches || !card.offsetHeight)
          return
        var mapBox = map.getContainer().getBoundingClientRect()
        // On a small phone the centred card would cover the lowest map
        // button, so there it sits just below the buttons instead.
        card.style.top = card.style.transform = ""
        var cardBox = card.getBoundingClientRect()
        var buttons = 0
        map.getContainer().querySelectorAll(".leaflet-top .leaflet-control").forEach(function(control) {
          var box = control.getBoundingClientRect()
          if (box.height && box.right > cardBox.left && box.left < cardBox.right)
            buttons = Math.max(buttons, box.bottom)
        })
        if (buttons && cardBox.top < buttons + 10) {
          card.style.top = buttons + 10 + "px"
          card.style.transform = "none"
          cardBox = card.getBoundingClientRect()
        }
        var pin = map.latLngToContainerPoint(player.getLatLng())
        var wantedY = Math.max(64, cardBox.top - mapBox.top - 14)
        var wantedX = mapBox.width / 2
        if (Math.abs(pin.y - wantedY) > 1 || Math.abs(pin.x - wantedX) > 1)
          map.panBy([pin.x - wantedX, pin.y - wantedY], { animate: false })
      }
      setTimeout(liftPinAboveStartCard, 0)
      $(window).on("load", liftPinAboveStartCard)
      if (window.visualViewport)
        window.visualViewport.addEventListener("resize", liftPinAboveStartCard)

      // A zone's outline pulses once as the player walks into it.
      var within = {}
      function pulseEntered(loc) {
        var point = L.latLng(loc)
        zones.forEach(function(zone, id) {
          var ring = zone && map.hasLayer(zone) && zone.getLatLngs()[0]
          var inside = false
          if (ring && ring.length > 2 && zone.getBounds().contains(point)) {
            for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
              if ((ring[i].lat > point.lat) !== (ring[j].lat > point.lat) &&
                  point.lng < (ring[j].lng - ring[i].lng) * (point.lat - ring[i].lat) / (ring[j].lat - ring[i].lat) + ring[i].lng)
                inside = !inside
            }
          }
          var path = zone && zone.getElement && zone.getElement()
          if (inside && !within[id] && path) {
            path.classList.remove("zone-entered")
            void path.getBoundingClientRect()
            path.classList.add("zone-entered")
          }
          within[id] = inside
        })
      }
      this.listenTo(mMAP, "evt-map-set-player-location", function(loc) {
        player.setLatLng(loc)
        pulseEntered(loc)
      })

      // mMAP.Setup(location) event
      this.listenTo(mMAP, "evt-map-start", function(loc) {
        mapStarted = true
        map.viewport.start()
        if (testTarget && showTestTarget) {
          testTarget.addTo(map)
          fitTestTarget()
        } else {
          map.setView(loc, _closeZoom(), { animate: false })
        }
        centreAfterPoster = true
        posterClosedAt = 0
        centrePinAboveSheet()
        if (!testTarget || !showTestTarget) setTimeout(clearOfColumn, 0)
      })

      // On a phone the poster covers the map, and Play brings the sheet back
      // to its usual size. Once the map shows again (after any message that
      // follows Play) the green pin is centred in the part of the map above
      // the sheet, following it for a moment while it settles;
      // after that the map is the player's to move.
      centreAfterPoster = false
      var posterClosedAt = 0
      function centrePinAboveSheet() {
        var panel = document.getElementById("emulator-panel")
        var splash = document.getElementById("id-splashscreen")
        if (!centreAfterPoster || !compactScreen.matches || !panel || !panel.offsetHeight
            || panel.classList.contains("mobile-player-expanded") || panel.classList.contains("mobile-player-hidden")
            || (splash && !splash.hidden)
            || document.documentElement.getAttribute("data-mobile-layout") !== "sheet")
          return
        var mapBox = map.getContainer().getBoundingClientRect()
        var bottom = Math.min(panel.getBoundingClientRect().top, mapBox.bottom)
        // A message that follows Play still covers the map: wait for it.
        if (bottom - mapBox.top < 120)
          return
        if (!posterClosedAt)
          posterClosedAt = Date.now()
        else if (Date.now() - posterClosedAt > 1000) {
          centreAfterPoster = false
          return
        }
        if (testTarget && map.hasLayer(testTarget)) return fitTestTarget()
        var pin = map.latLngToContainerPoint(player.getLatLng())
        // The pin's point is its tip, so its head sits half a pin above it.
        var wantedY = (bottom - mapBox.top) / 2 + 22
        var wantedX = mapBox.width / 2
        if (Math.abs(pin.y - wantedY) > 1 || Math.abs(pin.x - wantedX) > 1)
          map.panBy([pin.x - wantedX, pin.y - wantedY], { animate: false })
      }
      $(document).on("webwigo-sheet-resized", centrePinAboveSheet)
      var fleetMap = createFleetMap(map, function() { centreAfterPoster = false })
      this.listenTo(App, "evt-app-on-window-resize", centrePinAboveSheet)

      // mMAP.Reset() event
      this.listenTo(mMAP, "evt-map-reset", function() {
        mapStarted = false
        map.viewport.reset()
        focusedZone = null
        visibleZones.clear()
        fleetMap.reset()
        if (testTarget) testTarget.remove()
        for(var i = 0 ; i < zones.length ; i++) {
          var zone = zones[i]
          if (zone && map.hasLayer(zone))
            map.removeLayer(zone)
          zones[i] = null
        }
        pins.clear()
        within = {}
      })

      // mMAP.RefreshZone(zone) event (insert a zone)
      this.listenTo(mMAP, "evt-map-insert-zone", function(zone) {
        var id = zone.idx

        if (zones[id] == null)
          zones[id] = L.polygon([], { weight: 3, fillOpacity: 0.15 })

        zones[id].setStyle({ color: zone.visible ? ZONE_BLUE : ZONE_RED })
        zones[id].setLatLngs(zone.points)
        // The pin or name opens the zone; a click inside a big outline only names it.
        var label = document.createElement("span")
        label.textContent = zone.name+" ("+(zone.visible ? "visible" : "not visible")+")"
        zones[id].bindPopup(label)

        if (! map.hasLayer(zones[id]))
          zones[id].addTo(map)
        zones[id].redraw()
        const entry = pins.set(zone, zones[id])
        if (entry.hidden) visibleZones.delete(id)
        else visibleZones.set(id,entry)
        map.viewport.refresh()
        fleetMap.inserted(zone, zones[id])
        pulseEntered(player.getLatLng())
      })

      // mMAP.RefreshZone(zone) event (remove a zone)
      this.listenTo(mMAP, "evt-map-remove-zone", function(zone) {
        var id = zone.idx
        if (zones[id] && map.hasLayer(zones[id]))
          map.removeLayer(zones[id])
        fleetMap.removed(zone)
        pins.remove(id)
        visibleZones.delete(id)
        map.viewport.refresh()
      })
    },
  })

  // singleton
  var _instance;
  return function getViewEMap() {
    return (_instance = (_instance || new ViewEMap()))
  }
});
