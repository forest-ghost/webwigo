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
    var screen = document.getElementById("id-emul")
    var cartridge = ""

    back.on("click", function() {
      $("#id-detailscreen-ok").trigger("click")
    })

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

      var name = "Emulator"
      var category = ""
      if (popup.length)
        name = popup.find(".mobile-game-heading").first().text() || cartridge || name
      else if (detail.length) {
        name = $("#id-detailscreen-name").text() || name
        category = detail.attr("data-category")
      } else if (list.length) {
        name = list.children(".mobile-game-heading").text() || name
      } else if (splash.length)
        name = "New cartridge"
      else
        name = cartridge || name
      title.text(name)

      var parent = tabs.filter('[data-category="' + category + '"]').children("span").text()
      back.prop("hidden", !parent).attr("aria-label", "Back to " + parent).children("span").text(parent)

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
    refresh()

    // Dragging the handle up or down moves the sheet one size at a time.
    var sizes = ["hidden", "normal", "expanded"]
    var labels = { hidden: "Show player", normal: "Expand", expanded: "Hide player" }
    var dragStart = null
    var dragged = false

    function size() {
      return panel.hasClass("mobile-player-hidden") ? "hidden" : panel.hasClass("mobile-player-expanded") ? "expanded" : "normal"
    }

    function resize(next) {
      panel.toggleClass("mobile-player-hidden", next === "hidden").toggleClass("mobile-player-expanded", next === "expanded")
      handle.attr("aria-expanded", next !== "hidden").text(labels[next])
    }

    handle.on("pointerdown", function(event) {
      dragStart = event.clientY
      dragged = false
    })
    handle.on("pointerup pointercancel", function(event) {
      if (dragStart === null)
        return
      var moved = event.clientY - dragStart
      dragStart = null
      if (event.type !== "pointerup" || Math.abs(moved) < 24)
        return
      dragged = true
      var next = sizes[sizes.indexOf(size()) + (moved < 0 ? 1 : -1)]
      if (next)
        resize(next)
    })
    handle[0].addEventListener("click", function(event) {
      if (dragged) {
        dragged = false
        event.stopImmediatePropagation()
        event.preventDefault()
      }
    }, true)
  }
})
