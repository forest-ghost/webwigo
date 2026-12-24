/*
    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.
*/

define(["leaflet"], function(L) {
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

  function icon(zone, inside, selected) {
    const size = zone ? (selected ? 48 : 34) : (selected ? 28 : 22)
    const width = zone ? size : size + 4
    const height = zone ? size * 1.25 : width
    const tip = zone ? size * 1.14 : height / 2
    const color = inside ? "#14734a" : "var(--webwigo-blue)"
    // Android Logo.Draw uses a unit-height outline twice, first for the white rim.
    const outline = "M0 0C-.198-.30-.36-.37-.36-.64A.36.36 0 0 1 .36-.64C.36-.37.198-.30 0 0Z"
    const symbol = zone ? '<path d="' + outline + '" transform="translate(0 .08) scale(1.18)" fill="white"/>' +
      '<path d="' + outline + '" transform="scale(1.04)" fill="' + color + '"/>' + (inside ?
        '<path d="M-.15 -.67L-.045 -.565L.16 -.78" fill="none" stroke="white" stroke-width=".085" stroke-linecap="round" stroke-linejoin="round"/>' :
        '<circle cy="-.6656" r=".142272" fill="white"/>') :
      '<circle r=".5" fill="white"/><circle r="' + (.5-2.5/size) + '" fill="#ffc533"/>'
    return L.divIcon({
      className: "adventure-pin " + (zone ? "place-zone" : "place-object") + (inside ? " is-inside" : "") + (selected ? " is-selected" : ""),
      iconSize: [width,height], iconAnchor: [width/2,tip], popupAnchor: [0,-tip],
      html: '<svg aria-hidden="true" width="100%" height="100%" viewBox="0 0 ' + width + ' ' + height +
        '"><g transform="translate(' + width/2 + ' ' + tip + ') scale(' + size + ')">' + symbol + '</g></svg>'
    })
  }

  return {anchorFor, icon}
})
