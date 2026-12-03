/*
    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.
*/

// Pins that show where each zone is. Zones are often only a few metres
// across, so their outlines are hard to spot until you zoom in close.
//  - A small zone gets a flag pin standing on its centre, with its name.
//  - Pins closer than PIN_GAP pixels merge into one numbered badge; tapping
//    the badge zooms in until they come apart.
//  - Once a zone is wider than OUTLINE_PX on screen, its pin gives way to the
//    outline with the name just above it.
define([
  "leaflet"
], function(L) {

  var PIN_GAP    = 44
  var OUTLINE_PX = 24

  var FLAG = '<path d="M-3.5,-6v12" stroke="#fff" stroke-width="1.8" stroke-linecap="round"/>' +
             '<path d="M-2.6,-6.2h7l-1.8,2.6l1.8,2.6h-7z" fill="#fff"/>'

  function pinHtml(name) {
    return '<svg class="zone-pin-svg" viewBox="-15 -38 30 40" width="30" height="40" aria-hidden="true" focusable="false">' +
      '<path d="M0,-36a13,13 0 0 0 -13,13c0,9.5 13,21 13,21s13,-11.5 13,-21a13,13 0 0 0 -13,-13z" stroke="#fff" stroke-width="2.4"/>' +
      '<g transform="translate(0.5,-23)">' + FLAG + '</g></svg>' +
      '<span class="zone-name">' + _.escape(name) + '</span>'
  }

  // ---- where a zone's pin goes ----------------------------------------------

  function insideRing(pt, ring) {
    var inside = false
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[i], b = ring[j]
      if ((a.y > pt.y) !== (b.y > pt.y) && pt.x < (b.x - a.x) * (pt.y - a.y) / (b.y - a.y) + a.x)
        inside = !inside
    }
    return inside
  }

  function distanceToEdge(pt, ring) {
    var best = Infinity
    for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      var a = ring[j], b = ring[i]
      var dx = b.x - a.x, dy = b.y - a.y
      var t = dx || dy ? ((pt.x - a.x) * dx + (pt.y - a.y) * dy) / (dx * dx + dy * dy) : 0
      t = Math.max(0, Math.min(1, t))
      best = Math.min(best, Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)))
    }
    return best
  }

  // The point deepest inside the outline: the middle of a square, the thick
  // part of an L. A coarse grid, then finer grids around the best cell.
  function deepestPoint(ring) {
    var minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity
    ring.forEach(function(p) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x)
      minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y)
    })
    var best = L.point((minX + maxX) / 2, (minY + maxY) / 2)
    var bestScore = insideRing(best, ring) ? distanceToEdge(best, ring) : -1
    var cx = best.x, cy = best.y, w = maxX - minX, h = maxY - minY
    for (var round = 0; round < 5 && (w > 0 || h > 0); round++) {
      for (var i = 0; i <= 10; i++) for (var j = 0; j <= 10; j++) {
        var p = L.point(cx - w / 2 + w * i / 10, cy - h / 2 + h * j / 10)
        if (!insideRing(p, ring))
          continue
        var score = distanceToEdge(p, ring)
        if (score > bestScore) {
          bestScore = score
          best = p
        }
      }
      cx = best.x; cy = best.y; w /= 4; h /= 4
    }
    return best
  }

  function anchorFor(map, latlngs, center) {
    // Worked out in pixels at a fixed zoom so the maths is flat.
    var Z = 20
    var ring = latlngs.map(function(ll) { return map.project(ll, Z) })
    if (ring.length < 3)
      return L.latLngBounds(latlngs).getCenter()
    if (center) {
      var c = L.latLng(center)
      if (insideRing(map.project(c, Z), ring))
        return c
    }
    return map.unproject(deepestPoint(ring), Z)
  }

  // ---- the pins ------------------------------------------------------------

  return function ZonePins(map, options) {
    var layer   = L.layerGroup().addTo(map)
    var entries = {}
    var queued  = false
    var skipped = false

    function set(zone, polygon) {
      var latlngs = polygon.getLatLngs()[0] || []
      var entry = entries[zone.idx] = {
        idx    : zone.idx,
        name   : zone.name || "Zone",
        hidden : !zone.visible,
        polygon: polygon,
        anchor : latlngs.length ? anchorFor(map, latlngs, zone.center) : null
      }
      queue()
      return entry
    }

    function remove(idx) {
      delete entries[idx]
      queue()
    }

    function clear() {
      entries = {}
      layer.clearLayers()
    }

    function queue() {
      if (queued)
        return
      queued = true
      requestAnimationFrame(function() {
        queued = false
        render()
      })
    }

    function screenWidth(entry) {
      var b = entry.polygon.getBounds()
      var nw = map.latLngToContainerPoint(b.getNorthWest())
      var se = map.latLngToContainerPoint(b.getSouthEast())
      return Math.max(se.x - nw.x, se.y - nw.y)
    }

    function addMarker(latlng, icon, label, onClick) {
      var marker = L.marker(latlng, { icon: icon, keyboard: true, riseOnHover: true })
      marker.on("click", function(event) {
        L.DomEvent.stopPropagation(event)
        onClick()
      })
      marker.addTo(layer)
      var el = marker.getElement()
      if (el) {
        el.setAttribute("aria-label", label)
        el.setAttribute("title", label)
      }
      return marker
    }

    function render() {
      layer.clearLayers()
      // Grouping is measured on screen, so wait until the map is shown.
      skipped = !map.getContainer().offsetWidth
      if (skipped)
        return
      var pins = []
      Object.keys(entries).forEach(function(key) {
        var entry = entries[key]
        if (!entry.anchor || !map.hasLayer(entry.polygon))
          return
        if (screenWidth(entry) > OUTLINE_PX) {
          // Close enough to see the outline: just name it, above the top edge.
          var b = entry.polygon.getBounds()
          addMarker(L.latLng(b.getNorth(), entry.anchor.lng), L.divIcon({
            className : "zone-label" + (entry.hidden ? " zone-hidden" : ""),
            iconSize  : [0, 0],
            iconAnchor: [0, 0],
            html      : '<span class="zone-name">' + _.escape(entry.name) + '</span>'
          }), entry.name, function() { options.open(entry) })
          return
        }
        pins.push({ entry: entry, point: map.latLngToContainerPoint(entry.anchor) })
      })

      // Group pins that would sit on top of each other.
      var groups = []
      pins.forEach(function(pin) {
        var group = groups.find(function(g) { return g.point.distanceTo(pin.point) < PIN_GAP })
        if (group) {
          group.pins.push(pin)
          var n = group.pins.length
          group.point = L.point(
            (group.point.x * (n - 1) + pin.point.x) / n,
            (group.point.y * (n - 1) + pin.point.y) / n)
        }
        else
          groups.push({ point: pin.point, pins: [pin] })
      })

      groups.forEach(function(group) {
        if (group.pins.length == 1) {
          var entry = group.pins[0].entry
          addMarker(entry.anchor, L.divIcon({
            className : "zone-pin" + (entry.hidden ? " zone-hidden" : ""),
            iconSize  : [30, 40],
            iconAnchor: [15, 38],
            html      : pinHtml(entry.name)
          }), entry.name, function() { options.open(entry) })
          return
        }
        var members = group.pins.map(function(pin) { return pin.entry })
        var bounds = L.latLngBounds(members.map(function(e) { return e.anchor }))
        var names = members.map(function(e) { return e.name }).join(", ")
        addMarker(map.containerPointToLatLng(group.point), L.divIcon({
          className : "zone-group" + (members.every(function(e) { return e.hidden }) ? " zone-hidden" : ""),
          iconSize  : [32, 32],
          iconAnchor: [16, 16],
          html      : '<span aria-hidden="true">' + members.length + '</span>'
        }), members.length + " zones: " + names, function() {
          zoomInto(bounds, members)
        })
      })

      declutter()
    }

    function zoomInto(bounds, members) {
      var zoom = Math.min(map.getBoundsZoom(bounds.pad(0.5)), map.getMaxZoom())
      if (zoom <= map.getZoom()) {
        // Already as close as the map goes: list them instead.
        var list = document.createElement("div")
        list.className = "zone-group-list"
        members.forEach(function(entry) {
          var button = document.createElement("button")
          button.type = "button"
          button.textContent = entry.name
          button.addEventListener("click", function() {
            map.closePopup()
            options.open(entry)
          })
          list.appendChild(button)
        })
        L.popup({ closeButton: false }).setLatLng(bounds.getCenter()).setContent(list).openOn(map)
        return
      }
      map.setView(bounds.getCenter(), zoom)
    }

    // A name that runs into another pin or name is hidden; its pin stays,
    // and the name still reads out on hover and to a screen reader.
    function declutter() {
      var container = map.getContainer()
      var kept = []
      var markers = [].slice.call(container.querySelectorAll(".zone-pin, .zone-group"))
      var pinBoxes = markers.map(function(el) {
        var svg = el.querySelector("svg") || el
        return { el: el, box: svg.getBoundingClientRect() }
      })
      function overlaps(a, b, gap) {
        return !(a.right + gap < b.left || a.left - gap > b.right || a.bottom < b.top || a.top > b.bottom)
      }
      container.querySelectorAll(".zone-pin .zone-name, .zone-label .zone-name").forEach(function(name) {
        name.classList.remove("zone-name-hidden")
        var box = name.getBoundingClientRect()
        var own = name.parentNode
        var hit = pinBoxes.some(function(p) { return p.el !== own && overlaps(box, p.box, 0) }) ||
          kept.some(function(k) { return overlaps(box, k, 4) })
        if (hit)
          name.classList.add("zone-name-hidden")
        else
          kept.push(box)
      })
    }

    map.on("zoomend", queue)
    // Pin spacing depends on the zoom only, so a resize needs no new layout.
    map.on("resize", function() {
      if (skipped)
        queue()
    })

    return { set: set, remove: remove, clear: clear, refresh: queue }
  }
});
