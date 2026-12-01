/*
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

// Settings > Emulator look. The looks themselves are in css/looks.css.
define(["lib/m_gps", "lib/m_map", "app/gpsr"], function(mGPS, mMAP, getViewGpsr) {

  // The GPS look carries a readout of the simulated position under its screen.
  function setupReadout() {
    var readout = $('<div id="id-emulator-gps" role="status" aria-label="Simulated GPS position"></div>')
    var state = { run: mGPS.IsEnabled() }

    function render() {
      var panel = $("#emulator-panel")
      if (panel.length && !readout.parent().is(panel))
        panel.append(readout)
      var format = getViewGpsr.formatCoordinate
      var position = format(state.lat, "N", "S", 2) + "  " + format(state.lng, "E", "W", 3)
      readout.attr("data-state", state.run ? "on" : "off")
        .text(!state.run ? "GPS off" : position.trim() || "Waiting for a position")
    }

    mMAP.on("evt-map-set-player-location", function(location) {
      state.lat = location.lat
      state.lng = location.lng
      render()
    })
    mGPS.on("evt-gps-on-off-status", function(status) {
      state.run = status
      render()
    })
    return render
  }

  var LOOKS = [["default", "Default"], ["phone", "Phone"], ["gps", "GPS"], ["atlas", "Atlas"]]
  var KEY = "webwigo-emulator-look"

  // Settings > Phone layout: the game as a sheet under the map, or the
  // vertical layout with the map as a fifth category. See css/mobile.css.
  function setupPhoneLayout() {
    var LAYOUTS = [["sheet", "Sheet"], ["vertical", "Vertical"]]
    var KEY = "webwigo-mobile-layout"
    var button = $("#id-mobile-layout")
    var index = 0
    try {
      if (localStorage.getItem(KEY) === "vertical") index = 1
    } catch (error) {}

    function apply() {
      document.documentElement.setAttribute("data-mobile-layout", LAYOUTS[index][0])
      button.find(".toggle-state").text(LAYOUTS[index][1])
      button.attr("aria-label", "Phone layout: " + LAYOUTS[index][1] + ". Activate to change.")
      $(document).trigger("webwigo-mobile-layout")
    }

    button.on("click", function(event) {
      event.stopPropagation()
      index = (index + 1) % LAYOUTS.length
      try { localStorage.setItem(KEY, LAYOUTS[index][0]) } catch (error) {}
      apply()
    })
    apply()
  }

  return function setupEmulatorLook() {
    setupPhoneLayout()
    var button = $("#id-emulator-look")
    var index = 0
    var renderReadout = setupReadout()
    try {
      var saved = localStorage.getItem(KEY)
      LOOKS.forEach(function(look, i) { if (look[0] === saved) index = i })
    } catch (error) {}

    function apply() {
      document.documentElement.setAttribute("data-emulator-look", LOOKS[index][0])
      button.find(".toggle-state").text(LOOKS[index][1])
      button.attr("aria-label", "Emulator look: " + LOOKS[index][1] + ". Activate to change.")
      renderReadout()
    }

    button.on("click", function(event) {
      // Keep the Settings menu open so the looks can be compared.
      event.stopPropagation()
      index = (index + 1) % LOOKS.length
      try { localStorage.setItem(KEY, LOOKS[index][0]) } catch (error) {}
      apply()
    })
    apply()
  }
})
