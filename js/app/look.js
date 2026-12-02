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

// Settings > Emulator skin. The looks themselves are in css/looks.css.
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

  var COMPACT = "(max-width: 700px), (max-height: 480px) and (pointer: coarse)"
  var compact = window.matchMedia(COMPACT)

  // The sheet layout is written for phones in css/mobile.css. Desktop can use
  // it too, as a game column on the right, so the same rules are copied into
  // a second style sheet that is switched on only for that choice. The menus,
  // map controls and other page furniture keep their desktop styles.
  var PAGE_FURNITURE = /#header|#menu-|leaflet|#id-start|#id-debug|#id-tab-|^:root$|#id-webwigo-about|#id-mobile-position/
  var GAME_PANEL = /emulator-panel|emulator-dialog|#id-emul|mobile-|wig-/
  var desktopSheet
  function desktopSheetStyles() {
    if (desktopSheet)
      return desktopSheet
    var css = ""
    Array.prototype.forEach.call(document.styleSheets, function(sheet) {
      var rules
      try {
        rules = /\/(css\/(mobile|styles|looks)|js\/lib\/m_gui)\.css/.test(sheet.href || "") ? sheet.cssRules : []
      } catch (error) {
        rules = []
      }
      Array.prototype.forEach.call(rules, function(rule) {
        if (!rule.media || rule.media.mediaText.replace(/\s/g, "") !== COMPACT.replace(/\s/g, ""))
          return
        Array.prototype.forEach.call(rule.cssRules, function(inner) {
          if (inner.selectorText && GAME_PANEL.test(inner.selectorText) && !PAGE_FURNITURE.test(inner.selectorText))
            css += inner.cssText + "\n"
        })
      })
    })
    desktopSheet = $("<style>", { id: "id-desktop-sheet-styles", media: "not all" }).text(css).appendTo("head")[0]
    return desktopSheet
  }

  // True when the game is shown as tabs and a sheet rather than a window.
  window.webwigoSheetLayout = function() {
    return compact.matches || document.documentElement.getAttribute("data-desktop-layout") === "sheet"
  }

  // Settings > Screen layout. A phone chooses between the game as a sheet
  // under the map and the vertical layout with the map as a fifth category.
  // A desktop chooses between the Emulator window and the sheet as a column
  // on the right. Each kind of screen remembers its own choice.
  function setupScreenLayout() {
    var PHONE = [["sheet", "Sheet"], ["vertical", "Vertical"]]
    var DESKTOP = [["window", "Window"], ["sheet", "Sheet"]]
    var button = $("#id-mobile-layout")
    var chosen = { phone: 0, desktop: 0 }
    try {
      if (localStorage.getItem("webwigo-mobile-layout") === "vertical") chosen.phone = 1
      if (localStorage.getItem("webwigo-desktop-layout") === "sheet") chosen.desktop = 1
    } catch (error) {}

    function apply() {
      var phone = compact.matches
      var choices = phone ? PHONE : DESKTOP
      var choice = choices[phone ? chosen.phone : chosen.desktop]
      var root = document.documentElement
      var column = !phone && choice[0] === "sheet"
      // The copied phone rules read data-mobile-layout, so the column uses "sheet".
      root.setAttribute("data-mobile-layout", phone ? choice[0] : "sheet")
      root.setAttribute("data-desktop-layout", phone ? "window" : choice[0])
      if (column || desktopSheet)
        desktopSheetStyles().media = column ? "all" : "not all"
      button.find(".toggle-state").text(choice[1])
      button.attr("aria-label", "Screen layout: " + choice[1] + ". Activate to change.")
      $(document).trigger("webwigo-mobile-layout")
    }

    button.on("click", function(event) {
      event.stopPropagation()
      var phone = compact.matches
      var choices = phone ? PHONE : DESKTOP
      var kind = phone ? "phone" : "desktop"
      chosen[kind] = (chosen[kind] + 1) % choices.length
      try { localStorage.setItem(phone ? "webwigo-mobile-layout" : "webwigo-desktop-layout", choices[chosen[kind]][0]) } catch (error) {}
      apply()
    })
    if (compact.addEventListener)
      compact.addEventListener("change", apply)
    apply()
  }

  return function setupEmulatorLook() {
    setupScreenLayout()
    var button = $("#id-emulator-look")
    var index = 0
    var renderReadout = setupReadout()
    try {
      var saved = localStorage.getItem(KEY)
      LOOKS.forEach(function(look, i) { if (look[0] === saved) index = i })
    } catch (error) {}

    function apply() {
      // The looks dress the Emulator window, so the sheet column goes without.
      var column = document.documentElement.getAttribute("data-desktop-layout") === "sheet"
      document.documentElement.setAttribute("data-emulator-look", column ? "default" : LOOKS[index][0])
      button.prop("disabled", column).find(".toggle-state").text(column ? "Window only" : LOOKS[index][1])
      button.attr("aria-label", "Emulator skin: " + LOOKS[index][1] + ". Activate to change.")
      renderReadout()
      $(document).trigger("webwigo-emulator-skin", [document.documentElement.getAttribute("data-emulator-look")])
    }

    button.on("click", function(event) {
      // Keep the Settings menu open so the looks can be compared.
      event.stopPropagation()
      index = (index + 1) % LOOKS.length
      try { localStorage.setItem(KEY, LOOKS[index][0]) } catch (error) {}
      apply()
    })
    $(document).on("webwigo-mobile-layout", apply)
    apply()
  }
})
