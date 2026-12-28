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


// Phone layout of the emulator sheet: the title bar names the current screen
// and goes back, the tabs carry counts, and the handle can be dragged.
// The styling is in css/mobile.css.
define([], function() {

  return function setupMobileSheet(panel, handle) {
    var bar = panel.find(".ui-dialog-titlebar")
    var back = $('<button type="button" class="mobile-back" hidden><i class="fa fa-chevron-left" aria-hidden="true"></i><span></span></button>').prependTo(bar)
    var title = $('<span class="mobile-title" aria-hidden="true"></span>').insertAfter(back)
    // A category list closes with this button, a swipe down, or its own tab.
    var close = $('<button type="button" class="mobile-close" aria-label="Close list" hidden><i class="fa fa-times" aria-hidden="true"></i></button>').insertAfter(title)
    close.on("click", closeList)
    // The Default skin's desktop window goes back from its title bar, where
    // a list is named and a detail names the list it came from.
    var windowBack = $('<button type="button" class="window-back" hidden><i class="fa fa-chevron-left" aria-hidden="true"></i></button>').prependTo(bar)
    var windowTitle = $('<span class="window-title" aria-hidden="true" hidden></span>').insertAfter(windowBack)
    windowBack.on("click", function() {
      if (shown("#id-detailscreen").length)
        $("#id-detailscreen-ok").trigger("click")
      else
        $("#id-listscreen-back").trigger("click")
    })
    var screen = document.getElementById("id-emul")
    var cartridge = ""
    var sizes = ["hidden", "normal", "expanded"]
    var labels = { hidden: "Show player", normal: "Expand", expanded: "Hide player" }
    var openedForSplash = false
    var listCategory = ""
    var hadPopup = false
    var toMap = 0

    // Vertical layout: the map is a fifth category under the other four and
    // the simulated position stays along the bottom of the screen.
    var foot = $('<div class="mobile-vertical-foot"><button type="button" class="mobile-map-row"><i class="fa fa-map-o" aria-hidden="true"></i><span><b>Map</b><small>Move the player and see the zones</small></span><i class="fa fa-angle-right" aria-hidden="true"></i></button></div>').appendTo(panel)
    var position = $('<button type="button" id="id-mobile-position" title="Turn the simulated GPS on or off"><span></span></button>').appendTo(document.body)
    foot.on("click", "button", function() { resize("hidden") })
    position.on("click", function() { $("#id-gpsr-toggle-onoff").trigger("click") })

    // A list or detail that covers the map turns the blue bar into the
    // screen's own top bar: a round Back at the top left and the category in
    // the middle. A detail's name sits in its own bar below, so a long one
    // wraps instead of being cut off. Stop, Reload and Menu come back with
    // the map.
    var screenBar = $('<div id="screen-bar" hidden><button type="button" class="screen-back"><i class="fa fa-chevron-left" aria-hidden="true"></i></button><span class="screen-where"><i class="fa" aria-hidden="true"></i><span></span></span></div>').appendTo("#header")
    window.WherigoPlayerUI.browsingKeys(panel[0], screenBar.children(".screen-back")[0])
    screenBar.children(".screen-back").on("click", function() {
      if (!back.prop("hidden"))
        back.trigger("click")
      else
        close.trigger("click")
    })

    function vertical() {
      return document.documentElement.getAttribute("data-mobile-layout") === "vertical"
    }

    back.on("click", function() {
      if (vertical() && panel.hasClass("mobile-player-hidden"))
        resize("normal")
      else if (shown("#id-detailscreen").length)
        $("#id-detailscreen-ok").trigger("click")
      else
        $("#id-listscreen-back").trigger("click")
    })

    // Closes whatever is being browsed, a list or one of its details, so only
    // the map and the tabs remain.
    function closeList() {
      $(document).trigger("webwigo-close-browsing")
    }

    function listOpen() {
      return !vertical() && shown("#id-listscreen").length && !shown("#id-detailscreen, #id-messagebox, #id-getinput").length
    }

    function shown(selector) {
      return $(screen).children(selector).not("[hidden]")
    }

    function refresh() {
      var tabs = panel.find(".mobile-category-bar button")
      var splash = shown("#id-splashscreen")
      var detail = shown("#id-detailscreen")
      var list = shown("#id-listscreen")
      var popup = shown("#id-messagebox, #id-getinput")
      if (splash.length)
        cartridge = splash.find("h4.wig-header").first().text()
      // A newly loaded cartridge opens on its poster at full size, as other
      // Wherigo players show it: the sheet fills the screen up to the menu
      // bar and nothing drags, shrinks or hides it. Play is the only way on,
      // and it brings the sheet back to its usual size.
      if (splash.length && window.webwigoSheetLayout() && !vertical() && size() !== "expanded") {
        openedForSplash = true
        return resize("expanded")
      }
      if (!splash.length && openedForSplash) {
        openedForSplash = false
        if (size() === "expanded")
          return resize("normal")
      }

      // A list with nothing in it has no use for the tallest size, so moving
      // from a full category to an empty one lets the sheet drop back.
      var showing = list.length && !detail.length && !popup.length ? list.attr("data-category") || "" : ""
      if (showing !== listCategory) {
        listCategory = showing
        if (showing && !vertical() && size() === "expanded" && !list.find(".wig-list-item").length)
          return resize("normal")
      }

      // With nothing left to browse the tallest sheet would be a blank panel
      // over the map, so closing a full screen list or detail drops it back.
      if (!vertical() && size() === "expanded" && !splash.length && !list.length && !detail.length && !popup.length)
        return resize("normal")

      // A message or an input has to be answered before the map comes back,
      // and one that arrives while the map is showing brings the game up.
      // The poster is the same: the way on is Play.
      var locked = !!(popup.length || splash.length)
      if (locked !== panel.hasClass("mobile-locked"))
        panel.toggleClass("mobile-locked", locked)
      // A waiting message or input, and the poster, also hold their size:
      // no swipe moves them.
      panel.toggleClass("mobile-message-locked", !!(popup.length || splash.length))
      // Vertical layout: once the last message or input is answered the map
      // comes back, not the menu. The short wait lets a message that follows
      // straight on take over without the map flashing by.
      if (vertical() && hadPopup && !popup.length) {
        clearTimeout(toMap)
        toMap = setTimeout(function() {
          if (vertical() && !shown("#id-messagebox, #id-getinput, #id-splashscreen").length && size() !== "hidden")
            resize("hidden")
        }, 150)
      }
      hadPopup = !!popup.length
      if (locked && size() === "hidden" && window.webwigoSheetLayout())
        return resize("normal")

      var name = "Emulator"
      var category = ""
      if (popup.length)
        name = popup.find(".mobile-game-heading").first().text()
      else if (detail.length) {
        name = $("#id-detailscreen-name").text() || name
        category = detail.attr("data-category")
      } else if (list.length) {
        name = list.children(".mobile-game-heading").text() || name
      } else
        name = cartridge || name
      var parent = tabs.filter('[data-category="' + category + '"]').children("span").text()
      if (vertical()) {
        // Every screen leads back to the categories, the map included.
        if (panel.hasClass("mobile-player-hidden")) {
          parent = popup.length || detail.length || list.length ? "Back" : "Menu"
          name = "Map"
        } else if (!popup.length && !detail.length && list.length)
          parent = "Menu"
        else if (popup.length)
          parent = ""
      }
      title.text(name)
      var stepBack = !popup.length && !splash.length && (detail.length || list.length)
      var from = !stepBack ? "" : detail.length ? (list.length ? list.children(".mobile-game-heading").text() : tabs.filter('[data-category="' + category + '"]').children("span").text()) : "Menu"
      var windowName = !stepBack ? "" : detail.length ? from || name : name
      if (windowTitle.text() !== windowName)
        windowTitle.text(windowName)
      if (windowBack.prop("hidden") === !!stepBack) {
        windowBack.prop("hidden", !stepBack)
        windowTitle.prop("hidden", !stepBack)
      }
      if (stepBack && windowBack.attr("aria-label") !== "Back to " + (detail.length && from ? from : "the menu"))
        windowBack.attr("aria-label", "Back to " + (detail.length && from ? from : "the menu"))
      var browsing = listOpen() && !panel.hasClass("mobile-player-hidden")
      var count = browsing ? list.find(".wig-list-item").length : 0
      if (count) title.attr("data-count", count)
      else title.removeAttr("data-count")
      var reading = !vertical() && detail.length && !popup.length && !panel.hasClass("mobile-player-hidden")
      close.prop("hidden", !browsing && !reading).attr("aria-label", reading ? "Close" : "Close list")
      panel.toggleClass("mobile-closable", !!(browsing || reading))
      back.prop("hidden", !parent).attr("aria-label", parent === "Back" ? "Back" : "Back to " + parent).children("span").text(parent)

      var mapHidden = panel.hasClass("mobile-player-hidden")
      var covering = !!window.webwigoCompactScreen.matches && !popup.length && !splash.length &&
        (!back.prop("hidden") || !close.prop("hidden")) &&
        (vertical() || detail.length || size() === "expanded")
      var kind = !covering ? "" : mapHidden ? "map" : detail.length ? "detail" : "list"
      var where = kind === "detail" ? tabs.filter('[data-category="' + category + '"]') : $()
      if (!where.length && list.length && !mapHidden)
        where = tabs.filter('[data-category="' + list.attr("data-category") + '"]')
      var label = kind === "detail" ? where.children("span").text() || parent : mapHidden ? "Map" : where.children("span").text() || name
      var icon = mapHidden ? "fa fa-map-o" : where.children("i").attr("class") || "fa"
      screenBar.prop("hidden", !kind)
      screenBar.find(".screen-where > span").text(label)
      screenBar.find(".screen-where > i").attr("class", icon)
      screenBar.children(".screen-back").attr("aria-label", !back.prop("hidden") ? back.attr("aria-label") : close.attr("aria-label"))
      if (document.documentElement.getAttribute("data-screen-bar") !== (kind || null)) {
        if (kind) document.documentElement.setAttribute("data-screen-bar", kind)
        else document.documentElement.removeAttribute("data-screen-bar")
      }

      var here = $("#id-latitude").text() + "  " + $("#id-longitude").text()
      var running = $("#id-gpsr-toggle-onoff").attr("aria-pressed") !== "false"
      position.children("span").text(running ? here.trim() || "Waiting for a position" : "GPS off")
      position.attr("data-state", running ? "on" : "off")
        .attr("aria-label", "Simulated GPS " + (running ? "on, " + here.trim() : "off"))
      // Mark empty categories so the vertical layout can leave their badge out.
      $("#id-mainscreen .wig-category-count").each(function() {
        var empty = this.textContent.trim() === "0"
        if (this.hasAttribute("data-empty") !== empty)
          this.toggleAttribute("data-empty", empty)
      })

      var open = (detail.length ? detail : list).attr("data-category")
      tabs.each(function() {
        var count = $(this).children(".mobile-tab-count")
        if (!count.length)
          count = $('<b class="mobile-tab-count" aria-hidden="true"></b>').appendTo(this)
        var items = Number($("#id-mainscreen-items-" + this.dataset.category + " .wig-category-count").text())
        var label = items > 0 ? String(items) : ""
        if (count.text() !== label) {
          var first = !count[0].hasAttribute("data-counted")
          count.text(label).attr("data-counted", "")
          // A pop draws the eye to a category that has just gained or lost something.
          if (!first && label) {
            count.removeClass("count-pop")
            void count[0].offsetWidth
            count.addClass("count-pop")
          }
        }
        if (this.dataset.category === open) this.setAttribute("data-open", "")
        else this.removeAttribute("data-open")
      })
    }

    new MutationObserver(refresh).observe(screen, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden", "data-category"]
    })
    new MutationObserver(refresh).observe(panel[0], { attributes: true, attributeFilter: ["class"] })
    var toaster = document.getElementById("id-tab-gpsr-toaster")
    if (toaster)
      new MutationObserver(refresh).observe(toaster, { childList: true, subtree: true, characterData: true })
    window.webwigoCompactScreen.addEventListener("change", refresh)
    $(document).on("webwigo-mobile-layout", function() {
      // A poster already on screen fills the layout just chosen.
      openedForSplash = false
      refresh()
    })
    refresh()

    // Dragging the handle up or down moves the sheet one size at a time.
    var dragStart = null
    var dragged = false

    function size() {
      return panel.hasClass("mobile-player-hidden") ? "hidden" : panel.hasClass("mobile-player-expanded") ? "expanded" : "normal"
    }

    function resize(next) {
      panel.toggleClass("mobile-player-hidden", next === "hidden").toggleClass("mobile-player-expanded", next === "expanded")
      handle.attr("aria-expanded", next !== "hidden").text(labels[next])
      refresh()
    }

    // The whole title bar drags, so the swipe need not start on the handle.
    bar.on("pointerdown", function(event) {
      // Dragging the floating window must never collapse it like a sheet.
      dragStart = window.webwigoSheetLayout() ? event.clientY : null
      dragged = false
    })
    // A mouse may let go below the bar, so the release is heard on the document.
    $(document).on("pointerup pointercancel", function(event) {
      if (dragStart === null)
        return
      var moved = event.clientY - dragStart
      dragStart = null
      if (!window.webwigoSheetLayout() || event.type !== "pointerup" || Math.abs(moved) < 24 || panel.hasClass("mobile-message-locked"))
        return
      dragged = true
      // Swiping an open list down closes it; the next swipe hides the player.
      if (moved > 0 && size() === "normal" && listOpen())
        return closeList()
      var next = sizes[sizes.indexOf(size()) + (moved < 0 ? 1 : -1)]
      if (next === "hidden" && panel.hasClass("mobile-locked"))
        return
      if (next)
        resize(next)
    })
    bar[0].addEventListener("click", function(event) {
      if (dragged) {
        dragged = false
        event.stopImmediatePropagation()
        event.preventDefault()
      }
    }, true)
  }
})
