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
    var screen = document.getElementById("id-emul")
    var cartridge = ""
    var sizes = ["hidden", "normal", "expanded"]
    var labels = { hidden: "Show player", normal: "Expand", expanded: "Hide player" }
    var compact = window.matchMedia("(max-width: 700px), (max-height: 480px) and (pointer: coarse)")
    var onSplash = false
    var openedForSplash = false
    var listCategory = ""

    // Vertical layout: the map is a fifth category under the other four and
    // the simulated position stays along the bottom of the screen.
    var foot = $('<div class="mobile-vertical-foot"><button type="button" class="mobile-map-row"><i class="fa fa-map-o" aria-hidden="true"></i><span><b>Map</b><small></small></span><i class="fa fa-angle-right" aria-hidden="true"></i></button></div>').appendTo(panel)
    var position = $('<button type="button" id="id-mobile-position" title="Turn the simulated GPS on or off"><span></span></button>').appendTo(document.body)
    foot.on("click", "button", function() { resize("hidden") })
    position.on("click", function() { $("#id-gpsr-toggle-onoff").trigger("click") })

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

    // The sheet slides down behind the tabs before the list really closes.
    var still = window.matchMedia("(prefers-reduced-motion: reduce)")
    var closing = false
    function closeList() {
      function done() {
        $("#id-listscreen-back").trigger("click")
        panel.removeClass("mobile-sheet-closing")
        closing = false
      }
      if (closing)
        return
      if (still.matches || !compact.matches || vertical() || panel.hasClass("mobile-player-hidden"))
        return done()
      closing = true
      panel[0].style.setProperty("--sheet-tabs", (panel.children(".mobile-category-bar").outerHeight() || 0) + "px")
      panel.removeClass("mobile-sheet-opening").addClass("mobile-sheet-closing")
      setTimeout(done, 190)
    }
    // Tapping the open tab closes its list the same way.
    panel[0].addEventListener("click", function(event) {
      var tab = event.target.closest && event.target.closest(".mobile-category-bar button[data-open]")
      if (tab && listOpen() && !panel.hasClass("mobile-player-hidden")) {
        event.stopImmediatePropagation()
        event.preventDefault()
        closeList()
      }
    }, true)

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
      // Like the Wherigo apps, a newly loaded cartridge opens on its poster
      // filling the screen under the menu. Pressing Play brings the map back.
      if (!!splash.length !== onSplash) {
        onSplash = !!splash.length
        if (onSplash && compact.matches && !vertical() && size() !== "expanded") {
          openedForSplash = true
          return resize("expanded")
        }
        if (!onSplash && openedForSplash) {
          openedForSplash = false
          if (size() === "expanded")
            return resize("normal")
        }
      }

      // A list with nothing in it has no use for the tallest size, so moving
      // from a full category to an empty one lets the sheet drop back.
      var showing = list.length && !detail.length && !popup.length ? list.attr("data-category") || "" : ""
      if (showing !== listCategory) {
        if (showing && !listCategory && !vertical()) {
          // A list opening from the resting map slides up from the tabs.
          panel[0].style.setProperty("--sheet-tabs", (panel.children(".mobile-category-bar").outerHeight() || 0) + "px")
          panel.addClass("mobile-sheet-opening").one("animationend", function() { panel.removeClass("mobile-sheet-opening") })
        }
        listCategory = showing
        if (showing && !vertical() && size() === "expanded" && !list.find(".wig-list-item").length)
          return resize("normal")
      }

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
      var browsing = listOpen() && !panel.hasClass("mobile-player-hidden")
      var count = browsing ? list.find(".wig-list-item").length : 0
      if (count) title.attr("data-count", count)
      else title.removeAttr("data-count")
      close.prop("hidden", !browsing)
      back.prop("hidden", !parent).attr("aria-label", parent === "Back" ? "Back" : "Back to " + parent).children("span").text(parent)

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
      foot.find("small").text($("#id-mainscreen-items-1 .wig-text-item").first().text())

      var open = (detail.length ? detail : list).attr("data-category")
      tabs.each(function() {
        var count = $(this).children(".mobile-tab-count")
        if (!count.length)
          count = $('<b class="mobile-tab-count" aria-hidden="true"></b>').appendTo(this)
        var items = Number($("#id-mainscreen-items-" + this.dataset.category + " .wig-category-count").text())
        count.text(items > 0 ? items : "")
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
    $(document).on("webwigo-mobile-layout", refresh)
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
      dragStart = event.clientY
      dragged = false
    })
    // A mouse may let go below the bar, so the release is heard on the document.
    $(document).on("pointerup pointercancel", function(event) {
      if (dragStart === null)
        return
      var moved = event.clientY - dragStart
      dragStart = null
      if (event.type !== "pointerup" || Math.abs(moved) < 24)
        return
      dragged = true
      // Swiping an open list down closes it; the next swipe hides the player.
      if (moved > 0 && size() === "normal" && listOpen())
        return closeList()
      var next = sizes[sizes.indexOf(size()) + (moved < 0 ? 1 : -1)]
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
