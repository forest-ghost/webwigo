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

define(["app/prefs"], function(prefs) {
  var compact = window.webwigoCompactScreen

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
    // js/layout.js switches these rules on and off, so they are found by
    // where they were written and not by their query.
    window.webwigoCompactRules.forEach(function(rule) {
      if (rule.parentRule || !/\/(css\/(mobile|styles|panel|polish|explorer)|js\/lib\/m_gui)\.css/.test(rule.parentStyleSheet.href || ""))
        return
      Array.prototype.forEach.call(rule.cssRules, function(inner) {
        if (inner.selectorText && GAME_PANEL.test(inner.selectorText) && !PAGE_FURNITURE.test(inner.selectorText))
          css += inner.cssText + "\n"
      })
    })
    desktopSheet = $("<style>", { id: "id-desktop-sheet-styles", media: "not all" }).text(css).appendTo("head")[0]
    return desktopSheet
  }

  // True when the game is shown as tabs and a sheet rather than a window.
  window.webwigoSheetLayout = function() {
    return compact.matches || document.documentElement.getAttribute("data-desktop-layout") === "sheet"
  }

  // Settings > Screen layout. Automatic, the default, follows the shape of
  // the screen (js/layout.js): taller than wide gets the sheet, on a phone
  // under the map and on a larger screen as a column on the right, and wider
  // than tall gets the Emulator window. A phone can also be kept on the sheet
  // or the vertical layout with the map as a fifth category, and a desktop on
  // the window or the column. Each kind of screen remembers its own choice,
  // which holds until Automatic is picked again.
  function setupScreenLayout() {
    var AUTO = ["auto", "Automatic"]
    var PHONE = [AUTO, ["sheet", "Sheet"], ["vertical", "Vertical"]]
    var DESKTOP = [AUTO, ["window", "Window"], ["sheet", "Sheet"]]
    var layout = window.webwigoLayout
    var button = $("#id-mobile-layout")
    function saved(key, choices) {
      var value = prefs.get(key)
      var index = 1
      choices.forEach(function(choice, i) { if (i && choice[0] === value) index = i })
      return index
    }
    var chosen = {
      phone: saved("explorer-mobile-layout", PHONE),
      desktop: saved("explorer-desktop-layout", DESKTOP)
    }
    var shown

    function apply() {
      var phone = compact.matches
      var choices = phone ? PHONE : DESKTOP
      var choice = layout.auto() ? AUTO : choices[phone ? chosen.phone : chosen.desktop]
      // Automatic shows a phone the sheet, and a larger screen the column
      // when taller than wide.
      var used = choice !== AUTO ? choice[0] : phone ? "sheet" : layout.portrait() ? "sheet" : "window"
      var root = document.documentElement
      var column = !phone && used === "sheet"
      var key = (phone ? "phone/" : "desktop/") + used
      button.find(".toggle-state").text(choice[1])
      button.attr("aria-label", "Screen layout: " + choice[1] + ". Activate to change.")
      if (key === shown)
        return
      shown = key
      // The copied phone rules read data-mobile-layout, so the column uses "sheet".
      root.setAttribute("data-mobile-layout", phone ? used : "sheet")
      root.setAttribute("data-desktop-layout", phone ? "window" : used)
      if (column || desktopSheet)
        desktopSheetStyles().media = column ? "all" : "not all"
      $(document).trigger("webwigo-mobile-layout")
    }

    button.on("click", function(event) {
      event.stopPropagation()
      var phone = compact.matches
      var choices = phone ? PHONE : DESKTOP
      var kind = phone ? "phone" : "desktop"
      // Automatic, then each layout of this kind of screen, then Automatic again.
      var next = layout.auto() ? 1 : chosen[kind] + 1
      if (next < choices.length) {
        chosen[kind] = next
        prefs.set(phone ? "explorer-mobile-layout" : "explorer-desktop-layout", choices[next][0])
      }
      // Turning Automatic on or off may change the kind of screen, which
      // calls apply through the compact listener; otherwise call it here.
      var before = shown
      layout.setAuto(next >= choices.length)
      if (shown === before)
        apply()
    })
    compact.addEventListener("change", apply)
    layout.onTurn(apply)
    apply()
  }

  return setupScreenLayout
})
