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

define(["lib/m_map"], function(map) {
  const gps = _.extend({}, Backbone.Events)
  let watch = null
  let generation = 0
  let fix = null
  let playing = false
  let motion
  if (new URLSearchParams(location.search).get("motionLab") === "1") {
    import(new URL("js/motion-anchor.mjs", document.baseURI)).then(module => {
      motion = module.installMotionControl(gps)
      motion.setPlaying(playing)
    }).catch(error => console.warn("Motion experiment unavailable", error))
  }

  let override = false
  // A build without the sandbox control must ignore an old override session.
  const hasOverride = !!document.getElementById("id-gps-override")
  try { override = hasOverride && sessionStorage.getItem("explorer-gps-override") === "on" } catch {}
  let start = null

  function valid(loc) {
    return loc && Number.isFinite(loc.lat) && Math.abs(loc.lat) <= 90 &&
      Number.isFinite(loc.lng) && Math.abs(loc.lng) <= 180
  }

  function publish(next, center) {
    fix = next
    const point = {lat:fix.lat, lng:fix.lng}
    if (center) map.Start(point)
    else map.setPlayerLocation(point)
    gps.trigger("evt-gps-status", override ? "GPS override · drag pin" : "Accuracy ±" + Math.round(fix.accuracy) + " m")
    if (playing) gps.trigger("evt-gps-set-player-location", fix, fix.accuracy)
    gps.trigger("evt-gps-fix")
  }

  gps.isOverride = () => override
  gps.movePin = function(loc, center = false) {
    if (!override || !valid(loc)) return
    publish({lat:loc.lat, lng:loc.lng, accuracy:5, altitude:0, timestamp:Date.now()}, center)
  }
  // The override only fakes where the player stands. Zones always stay where
  // the cartridge put them: the pin starts about 100 ft (30 m) from the
  // cartridge's starting location, toward the equator, and can be dragged.
  function placeAtStart() {
    gps.movePin({lat:start.lat + (start.lat > 0 ? -1 : 1) * 30 / 111195, lng:start.lng}, true)
  }
  gps.cartridgeOpened = function(loc) {
    start = valid(loc) ? loc : null
    if (override && start) placeAtStart()
  }
  gps.setOverride = function(enabled, fallback) {
    if (!hasOverride || override === enabled) return
    const previous = fix
    override = enabled
    try { sessionStorage.setItem("explorer-gps-override", enabled ? "on" : "off") } catch {}
    gps.Stop()
    gps.trigger("evt-gps-override", enabled)
    if (!enabled) {
      if (playing) gps.Start()
    }
    else if (start) placeAtStart()
    else gps.movePin(previous || fallback, true)
  }

  gps.IsEnabled = () => watch !== null
  gps.getPlayerLocation = () => fix || {lat:360,lng:360}
  gps.Create = () => {}
  gps.SetPlaying = enabled => {
    playing = enabled
    gps.trigger("evt-gps-playing", playing)
    motion?.setPlaying(enabled)
  }
  gps.Start = function() {
    if (override || watch !== null) return
    if (!window.isSecureContext || !navigator.geolocation) {
      gps.trigger("evt-gps-status", "GPS unavailable")
      return
    }
    const token = ++generation
    gps.trigger("evt-gps-status", "Locating…")
    watch = navigator.geolocation.watchPosition(position => {
      if (token !== generation) return
      const {latitude:lat, longitude:lng, accuracy, altitude, heading, speed} = position.coords
      if (![lat,lng,accuracy,position.timestamp].every(Number.isFinite) || accuracy <= 0) return
      if (fix && fix.timestamp > position.timestamp) return
      const measured = {lat,lng,accuracy,altitude:Number.isFinite(altitude) ? altitude : 0,timestamp:position.timestamp,heading:speed > 0.8 && Number.isFinite(heading) ? heading : undefined}
      publish(motion ? motion.accept(measured) : measured, !fix)
    }, error => {
      if (token !== generation) return
      if (error.code === 1) gps.Stop()
      gps.trigger("evt-gps-status", error.code === 1 ? "GPS permission denied" : "Waiting for GPS…")
    }, {enableHighAccuracy:true, maximumAge:0, timeout:20000})
    gps.trigger("evt-gps-on-off-status", true)
  }
  gps.Stop = function() {
    generation++
    if (watch !== null) navigator.geolocation.clearWatch(watch)
    watch = null
    fix = null
    gps.trigger("evt-gps-fix")
    gps.trigger("evt-gps-on-off-status", false)
    gps.trigger("evt-gps-status", "Location is off.")
  }
  return gps
})
