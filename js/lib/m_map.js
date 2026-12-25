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
  "lib/m_rdr"
], function(mRDR) {

  var _this = {}
  var showHidden = false
  var currentZones = new Map()

  _this.showHiddenZones = function(enabled) {
    showHidden = enabled
    _this.trigger("evt-map-show-hidden", enabled)
    currentZones.forEach(function(zone) {
      _this.RefreshZone(zone)
    })
  }

  _this.setPlayerLocation = function(loc) {
    var bounds  = {
      lat:  84,
      lng: 180
    }
    // fix location according to bounds
    if (Math.abs(loc.lat) > bounds.lat)
      loc.lat = ((loc.lat > 0) ? +1 : -1) * bounds.lat
    if (Math.abs(loc.lng) > bounds.lng)
      loc.lng = ((loc.lng > 0) ? +1 : -1) * bounds.lng

    _this.trigger("evt-map-set-player-location", loc)
    return loc
  }

  //
  // Called when a zone is updated
  //
  // FIXME: should be Update()
  // FIXME: evt-map-zone-inserted
  // FIXME: evt-map-zone-removed
  _this.RefreshZone = function(zone) {
    currentZones.set(zone.idx, zone)
    if (zone.active && (zone.visible || (showHidden && mRDR.getReader().canSeeHiddenZones()))) {
      _this.trigger("evt-map-insert-zone", zone)
    } else {
      _this.trigger("evt-map-remove-zone", zone)
    }
  }

  _this.Reset = function() {
    currentZones.clear()
    _this.trigger("evt-map-reset")
  }

  // Where the player pin goes when a cartridge starts: about 100 feet outside
  // the first zone, so the player walks into it. The first zone is the first
  // one the cartridge defines that is active when it loads, or else simply the
  // first one it defines. The pin goes out from the zone towards the
  // cartridge's starting location (south if there is none, or it lies inside
  // the zone), and at least 100 feet from every edge. Returns undefined when
  // the cartridge has no zone with a usable outline.
  var START_GAP = 30.48 // metres = 100 ft

  _this.StartNearFirstZone = function(from) {
    var zones = Array.from(currentZones.values()).filter(function(zone) {
      return zone.points && zone.points.filter(function(p) {
        return Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
      }).length >= 3
    })
    var zone = zones.find(function(z) { return z.active }) || zones[0]
    if (!zone)
      return undefined

    var points = zone.points.filter(function(p) {
      return Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180
    })
    var lat0 = points.reduce(function(sum, p) { return sum + p.lat }, 0) / points.length
    var lng0 = points.reduce(function(sum, p) { return sum + p.lng }, 0) / points.length
    var mx = 111320 * Math.cos(lat0 * Math.PI / 180), my = 110540
    function toXY(p) { return { x: (p.lng - lng0) * mx, y: (p.lat - lat0) * my } }
    function toLatLng(q) { return { lat: lat0 + q.y / my, lng: lng0 + q.x / mx } }
    var poly = points.map(toXY)

    function inside(q) {
      var odd = false
      for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        var a = poly[i], b = poly[j]
        if ((a.y > q.y) !== (b.y > q.y) && q.x < (b.x - a.x) * (q.y - a.y) / (b.y - a.y) + a.x)
          odd = !odd
      }
      return odd
    }
    function edgeDistance(q) {
      var best = Infinity
      for (var i = 0, j = poly.length - 1; i < poly.length; j = i++) {
        var a = poly[j], b = poly[i]
        var dx = b.x - a.x, dy = b.y - a.y, len = dx * dx + dy * dy
        var t = len ? Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / len)) : 0
        best = Math.min(best, Math.hypot(q.x - a.x - t * dx, q.y - a.y - t * dy))
      }
      return best
    }

    // Walk out from the zone's centre point (the author's, if it is inside).
    var origin = { x: 0, y: 0 }
    if (zone.center && Number.isFinite(zone.center.lat) && Number.isFinite(zone.center.lng) && inside(toXY(zone.center)))
      origin = toXY(zone.center)
    var dir = { x: 0, y: -1 }
    if (from && Number.isFinite(from.lat) && Number.isFinite(from.lng) && !(from.lat === 360 && from.lng === 360)) {
      var f = toXY(from)
      var dist = Math.hypot(f.x - origin.x, f.y - origin.y)
      if (dist > 1 && !inside(f))
        dir = { x: (f.x - origin.x) / dist, y: (f.y - origin.y) / dist }
    }
    var size = poly.reduce(function(max, p) { return Math.max(max, Math.hypot(p.x - origin.x, p.y - origin.y)) }, 0)
    var step = Math.max(0.5, size / 200)
    var t = 0
    for (; t < size + 10 * START_GAP; t += step) {
      var q = { x: origin.x + t * dir.x, y: origin.y + t * dir.y }
      if (!inside(q) && edgeDistance(q) >= START_GAP)
        break
    }
    return toLatLng({ x: origin.x + t * dir.x, y: origin.y + t * dir.y })
  }

  _this.Start = function(loc) {
    _this.trigger("evt-map-start", _this.setPlayerLocation(loc))
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
