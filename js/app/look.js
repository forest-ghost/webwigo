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
define(["lib/m_gps", "lib/m_map", "app/gpsr", "app/prefs"], function(mGPS, mMAP, getViewGpsr, prefs) {

  // The GPS look carries a readout of the simulated position under its screen.
  function setupReadout() {
    var readout = $('<div id="id-emulator-gps" role="status" aria-label="Simulated GPS position"></div>')
    var state = { run: mGPS.IsEnabled() }

    function render() {
      var panel = $("#emulator-panel")
      if (panel.length && !readout.parent().is(panel))
        panel.append(readout)
      $("#id-emulator-status").attr("data-gps", state.run ? "on" : "off")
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

  // The Phone and GPS skins carry a status bar over the screen: the time and
  // the usual signal icons. The arrow dims while the simulated GPS is off.
  function setupStatusBar() {
    var bar = $('<div id="id-emulator-status" aria-hidden="true"><span class="status-time"></span>' +
      '<i class="fa fa-location-arrow"></i><i class="fa fa-signal"></i><i class="fa fa-wifi"></i><i class="fa fa-battery-full"></i></div>')
    function tick() {
      var now = new Date()
      var minutes = now.getMinutes()
      bar.children(".status-time").text((now.getHours() % 12 || 12) + ":" + (minutes < 10 ? "0" : "") + minutes)
    }
    tick()
    setInterval(tick, 15000)
    return bar
  }

  // The GPS skin has working keys under its screen. The rocker pad moves a
  // highlight bar over whatever can be pressed, ENTER presses it, BACK leaves
  // a list or a detail, FIND opens Locations and MAP centres the map.
  function setupKeys() {
    var keys = $('<div id="id-emulator-keys" role="group" aria-label="GPS keys">' +
      '<div><button type="button" class="gps-key" data-key="find">FIND</button><button type="button" class="gps-key" data-key="back">BACK</button></div>' +
      '<div class="gps-pad">' +
        '<button type="button" data-key="up" aria-label="Up">&#9650;</button><button type="button" data-key="left" aria-label="Left">&#9664;</button>' +
        '<button type="button" data-key="right" aria-label="Right">&#9654;</button><button type="button" data-key="down" aria-label="Down">&#9660;</button>' +
      '</div>' +
      '<div><button type="button" class="gps-key" data-key="enter">ENTER</button><button type="button" class="gps-key" data-key="map">MAP</button></div></div>')
    var PRESSABLE = "button, a[href], .wig-list-item, input:not([type=hidden]), textarea, select"

    function active() {
      return document.documentElement.getAttribute("data-emulator-look") === "gps"
    }
    function shown(selector) {
      return $("#id-emul").children(selector).not("[hidden]")
    }
    // The highlight always rests on something that can be pressed.
    function selection() {
      var all = $("#id-emul").find(PRESSABLE).filter(":visible").not(":disabled")
      var current = all.filter(".gps-sel").first()
      $("#id-emul .gps-sel").not(current).removeClass("gps-sel")
      if (!current.length)
        current = all.first().addClass("gps-sel")
      return { all: all, current: current }
    }
    function move(step) {
      var now = selection()
      if (!now.all.length)
        return
      var index = (now.all.index(now.current) + step + now.all.length) % now.all.length
      now.current.removeClass("gps-sel")
      var next = now.all.eq(index).addClass("gps-sel")
      if (next[0].scrollIntoView)
        next[0].scrollIntoView({ block: "nearest" })
    }
    var queued = false
    function refresh() {
      if (queued)
        return
      queued = true
      requestAnimationFrame(function() {
        queued = false
        if (active())
          selection()
        else
          $("#id-emul .gps-sel").removeClass("gps-sel")
      })
    }

    keys.on("click", "button", function() {
      var popup = shown("#id-messagebox, #id-getinput, #id-splashscreen").length
      switch (this.dataset.key) {
        case "up": case "left": move(-1); break
        case "down": case "right": move(1); break
        case "enter":
          var target = selection().current
          if (target.is("input, textarea, select")) target.trigger("focus")
          else if (target.length) target[0].click()
          break
        case "back":
          if (popup) break
          if (shown("#id-detailscreen").length) $("#id-detailscreen-ok").trigger("click")
          else if (shown("#id-listscreen").length) $("#id-listscreen-back").trigger("click")
          break
        case "find":
          if (!popup && shown("#id-listscreen").attr("data-category") !== "1")
            $('#emulator-panel .mobile-category-bar button[data-category="1"]').trigger("click")
          break
        case "map":
          $('#id-emap [aria-label="Center on player"]').each(function() { this.click() })
          break
      }
    })
    $(document).on("mouseenter", "#id-emul " + PRESSABLE.split(", ").join(", #id-emul "), function() {
      if (active()) {
        $("#id-emul .gps-sel").removeClass("gps-sel")
        $(this).addClass("gps-sel")
      }
    })
    keys.refresh = refresh
    keys.watch = function(screen) {
      new MutationObserver(refresh).observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "disabled"] })
    }
    return keys
  }

  // The Phone skin's home screen has shortcut icons beside the cartridge.
  // Each one presses the control it stands for.
  $(document).on("click", ".wig-splash-apps button", function() {
    var target = {
      map: '#id-emap [aria-label="Center on player"]',
      settings: "#id-webwigo-more-menu",
      code: "#id-tab-btn-code",
      sound: "#id-webwigo-audio-toggle"
    }[this.dataset.app]
    // Wait for this click to finish, or it would close the menu it opens.
    setTimeout(function() { $(target).each(function() { this.click() }) })
  })
  // The Sound shortcut is an on/off button, like the Settings toggle it presses.
  function syncSoundShortcut() {
    var on = $("#id-webwigo-audio-toggle").attr("aria-pressed") !== "false"
    $('.wig-splash-apps [data-app="sound"]').attr({ "aria-pressed": String(on), title: on ? "Turn sound off" : "Turn sound on" })
  }
  new MutationObserver(syncSoundShortcut).observe(document.getElementById("id-webwigo-audio-toggle"), { attributes: true, attributeFilter: ["aria-pressed"] })
  $(document).on("mouseenter focusin", '.wig-splash-apps [data-app="sound"]', syncSoundShortcut)

  // The Cartographer skin turns the button in the OK position into a wax
  // seal. A short label is stamped into the wax; a longer one is written under it.
  function markSeals() {
    $("#id-messagebox .wig-message-actions button:first-child, .wig-input-actions [type=submit], #id-detailscreen-ok").each(function() {
      var kind = $.trim($(this).text()).length <= 3 ? "word" : "mark"
      if (this.getAttribute("data-seal") !== kind)
        this.setAttribute("data-seal", kind)
    })
  }

  var LOOKS = [["default", "Default"], ["phone", "Phone"], ["gps", "GPS"], ["cartographer", "Cartographer"]]
  var KEY = "webwigo-emulator-look"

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
    // where they were written and not by their query. In player.css
    // the packager keeps phone-only rules inside a separate group.
    window.webwigoCompactRules.forEach(function(rule) {
      if (rule.parentRule || !/\/(css\/(mobile|styles|looks|polish|player)|js\/lib\/m_gui)\.css/.test(rule.parentStyleSheet.href || ""))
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
      phone: saved("webwigo-mobile-layout", PHONE),
      desktop: saved("webwigo-desktop-layout", DESKTOP)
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
        prefs.set(phone ? "webwigo-mobile-layout" : "webwigo-desktop-layout", choices[next][0])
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

  // Settings > Shortcut bar. The first WebWigo had a row of icons at the
  // left of the toolbar. On a desktop the row can stand in for the Play, Reload,
  // Load and Tools buttons. Each icon presses the button it stands in for.
  // Settings > Distance units: metres and kilometres, or feet and miles.
  function setupDistanceUnits() {
    var button = $("#id-distance-units")
    function apply() {
      require(["lib/m_tpl"], function(mTPL) {
        var name = mTPL.units() === "imperial" ? "Imperial" : "Metric"
        var hint = name === "Imperial" ? "feet and miles" : "metres and kilometres"
        button.find(".toggle-state").text(name)
        button.attr("aria-label", "Distance units: " + name + ", " + hint + ". Activate to change.")
        button.attr("title", "Showing " + hint)
      })
    }
    button.on("click", function(event) {
      // Keep the Settings menu open so the change can be seen.
      event.stopPropagation()
      require(["lib/m_tpl", "lib/m_scr"], function(mTPL, mSCR) {
        prefs.set(mTPL.UNITS_KEY, mTPL.units() === "imperial" ? "metric" : "imperial")
        apply()
        // Redraw the screen on show so its distances change at once.
        mSCR.Update()
      })
    })
    apply()
  }

  function setupShortcutBar() {
    // The saved key keeps the bar's first name, Classic toolbar.
    var KEY = "webwigo-classic-toolbar"
    var toggle = $("#id-shortcut-bar-toggle")
    var bar = $("#menu-shortcuts")
    var on = prefs.get(KEY) === "on"

    function sync() {
      bar.find("[data-shortcut^='#']").each(function() {
        var source = $($(this).attr("data-shortcut"))
        this.disabled = !source.length || source.prop("disabled")
      })
      var running = $("#menu-left").hasClass("cartridge-running")
      bar.find("[data-shortcut='#id-tab-btn-playstop']")
        .attr("aria-label", running ? "Stop cartridge" : "Play cartridge")
        .find("i").toggleClass("fa-stop", running).toggleClass("fa-play", !running)
    }

    function apply() {
      var shown = on && !compact.matches && !document.documentElement.hasAttribute("data-embedded")
      document.documentElement.setAttribute("data-shortcut-bar", shown ? "on" : "off")
      bar.prop("hidden", !shown)
      toggle.attr("aria-pressed", String(on))
      if (!compact.matches)
        $("#id-tab-load-toaster").appendTo(shown ? "#menu-shortcuts > .shortcut-load" : "#menu-left > .load-action")
      sync()
    }

    bar.on("click", "[data-shortcut]", function() {
      var target = $(this).attr("data-shortcut")
      if (target === "map")
        $.fn.fullpage.moveTo("map")
      else
        $(target).trigger("click")
    })
    $(document).on("webwigo-embedded", apply)
    toggle.on("click", function(event) {
      // Keep the Settings menu open so the change can be seen.
      event.stopPropagation()
      on = !on
      prefs.set(KEY, on ? "on" : "off")
      apply()
    })
    new MutationObserver(sync).observe(document.getElementById("menu-left"),
      { attributes: true, subtree: true, attributeFilter: ["disabled", "class"] })
    compact.addEventListener("change", apply)
    apply()
  }

  // Settings > Dark mode: a black theme for the whole site.
  function setupDarkMode() {
    var toggle = $("#id-dark-mode-toggle")
    function apply(on) {
      if (on) document.documentElement.setAttribute("data-theme", "dark")
      else document.documentElement.removeAttribute("data-theme")
      // The browser's own bar follows the toolbar's top colour.
      $("meta[name=theme-color]").attr("content", on ? "#0b3a86" : "#1a6ee0")
      toggle.attr("aria-pressed", String(on))
    }
    toggle.on("click", function(event) {
      // Keep the Settings menu open so the change can be seen.
      event.stopPropagation()
      var on = document.documentElement.getAttribute("data-theme") !== "dark"
      prefs.set("webwigo-dark-mode", on ? "on" : "off")
      // The two themes cross-fade where the browser can do it.
      if (document.startViewTransition && !window.matchMedia("(prefers-reduced-motion: reduce)").matches)
        document.startViewTransition(function() { apply(on) })
      else
        apply(on)
    })
    apply(document.documentElement.getAttribute("data-theme") === "dark")
  }

  return function setupEmulatorLook() {
    setupDarkMode()
    setupScreenLayout()
    setupShortcutBar()
    setupDistanceUnits()
    var button = $("#id-emulator-look")
    var index = 0
    var renderReadout = setupReadout()
    var status = setupStatusBar()
    var keys = setupKeys()
    // The Emulator window is built on first use, so the extras join it then.
    function dress() {
      var panel = $("#emulator-panel")
      if (!panel.length || status.parent().is(panel))
        return
      panel.prepend(status).append(keys)
      keys.watch(document.getElementById("id-emul"))
      new MutationObserver(markSeals).observe(document.getElementById("id-emul"), { childList: true, subtree: true })
      markSeals()
    }
    $(document).on("dialogopen", function() { setTimeout(apply) })
    var saved = prefs.get(KEY)
    // Cartographer replaced a skin called Atlas and kept its saved name.
    if (saved === "atlas")
      saved = "cartographer"
    LOOKS.forEach(function(look, i) { if (look[0] === saved) index = i })

    function apply() {
      // The looks dress the Emulator window, so the sheet column goes without.
      var column = document.documentElement.getAttribute("data-desktop-layout") === "sheet"
      document.documentElement.setAttribute("data-emulator-look", column ? "default" : LOOKS[index][0])
      // A phone has no Emulator window either, so the setting is greyed out there.
      var phone = compact.matches
      button.prop("disabled", column || phone).find(".toggle-state").text(phone ? "Desktop only" : column ? "Window only" : LOOKS[index][1])
      button.attr("aria-label", phone ? "Emulator skin: desktop only" : "Emulator skin: " + LOOKS[index][1] + ". Activate to change.")
      dress()
      renderReadout()
      keys.refresh()
      $(document).trigger("webwigo-emulator-skin", [document.documentElement.getAttribute("data-emulator-look")])
    }

    button.on("click", function(event) {
      // Keep the Settings menu open so the looks can be compared.
      event.stopPropagation()
      index = (index + 1) % LOOKS.length
      prefs.set(KEY, LOOKS[index][0])
      apply()
    })
    $(document).on("webwigo-mobile-layout", apply)
    apply()
  }
})
