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

//
// fullpage plugin sections
//
var SECTION_HOME = 1
var SECTION_CODE = 2
var SECTION_DATA = 3


define([
  "screenfull"
], function(screenfull) {

  var _this = {}

  //
  // boot 1st stage (before fullpage rendering)
  //
  _this.init0 = function() {
    var compact = window.webwigoCompactScreen
    var toolsMenu = $("#id-builder-tools + ul")
    var moreMenu = $("#id-webwigo-more-menu + ul")
    var groups = [toolsMenu, moreMenu].map(function(menu) {
      var heading = menu.children(".compact-menu-heading")
      var details = $("<details>", { name: "mobile-toolbar-section" })
      $("<summary>").text(heading.text()).appendTo(details)
      var list = $("<ul>").appendTo(details)
      var wrapper = $('<li class="mobile-menu-section">').append(details)
      heading.remove()
      return { menu: menu, entries: menu.children(), details: details, list: list, wrapper: wrapper }
    })
    var labels = {}
    var controls = {}
    _this.configureMenu = function(options, visibility) {
      controls = visibility
      groups[0].wrapper.toggleClass("embed-hidden", controls.tools === false)
      groups[1].wrapper.toggleClass("embed-hidden", controls.settings === false)
      $("#menu-right").toggleClass("embed-hidden", controls.settings === false)
      labels = options
      groups[0].details.children("summary").text(labels.tools || "Tools")
      groups[1].details.children("summary").text(labels.settings || "Settings")
      if (labels.settings)
        $("#id-webwigo-more-menu")[0].firstChild.nodeValue = labels.settings + " "
      arrangeMenus()
    }
    function arrangeMenus() {
      $("#header .toolbar-dropdown.open > button").trigger("click")
      groups.forEach(function(group) {
        group.details.prop("open", false)
        if (compact.matches) {
          group.entries.appendTo(group.list)
          group.wrapper.appendTo(toolsMenu)
        } else {
          group.entries.appendTo(group.menu)
          group.wrapper.detach()
        }
      })
      $("#id-tab-load-toaster").appendTo(compact.matches ? "#header" : "#menu-left > .load-action")
      var menuLabel = compact.matches ? "Menu" : labels.tools || "Tools"
      $("#tools-label").text(menuLabel)
      $("#id-builder-tools").attr("aria-label", menuLabel)
      $("#load-label").text(labels.load || "Load")
      $("#id-tab-btn-load").attr("aria-label", labels.load || (compact.matches ? "Load file" : "Load cartridge"))
    }
    toolsMenu.on("click", "summary", function(event) {
      event.stopPropagation()
      if (!this.parentElement.open)
        toolsMenu.find("details").prop("open", false)
    })
    toolsMenu.parent().on("show.bs.dropdown", function() {
      if (!compact.matches) return
      // Until a cartridge is loaded every Tools item is disabled, so the menu
      // opens on Settings instead.
      var loaded = controls.settings === false || (controls.tools !== false && !$("#id-tab-btn-info").prop("disabled"))
      groups.forEach(function(group) {
        group.details.prop("open", (group.menu === toolsMenu) === loaded)
      })
      toolsMenu.scrollTop(0)
    })
    arrangeMenus()
    compact.addEventListener("change", arrangeMenus)
    $("#id-webwigo-about").on("hidden.bs.modal", function() {
      $(compact.matches ? "#id-builder-tools" : "#id-webwigo-more-menu").trigger("focus")
    })

    // fullscreen management (screenfull)
    if (screenfull.enabled) {
      var fullscreenButton = $("#id-fullscreen-btn")
      function updateFullscreenLabel() {
        fullscreenButton.text(screenfull.isFullscreen ? "Exit fullscreen" : "Enter fullscreen")
      }
      fullscreenButton.parent().show()
      updateFullscreenLabel()
      fullscreenButton.on("click", function() {
        var api = screenfull.raw
        var target = document.documentElement
        var action = screenfull.isFullscreen ? document[api.exitFullscreen]() : target[api.requestFullscreen]()
        if (action && action.catch)
          action.catch(function() { window.alert("Fullscreen is unavailable in this browser window.") })
      })
      document.addEventListener(screenfull.raw.fullscreenchange, updateFullscreenLabel)
    }
  }

  //
  // propagate fullpage plugin events
  //
  _this.onSectionLeave = function(srcidx, dstidx, direction) {
    _this.trigger("evt-app-on-section-leave", srcidx, dstidx, direction)
  }

  _this.onSectionLoaded = function(anchor, index) {
    _this.trigger("evt-app-on-section-loaded", anchor, index)
  }

  _this.onWindowResize = function() {
    _this.trigger("evt-app-on-window-resize")
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
