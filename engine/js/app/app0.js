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

var WEBWIGO_VERSION = "2.0.1"

//
// fullpage plugin sections
//
var SECTION_HOME = 1
var SECTION_CODE = 2
var SECTION_DATA = 3
var SECTION_CONF = 4
var SECTION_HELP = 5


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
    // One Menu holds everything: the cartridge actions, the settings, and
    // last the actions that end a run. Phones fold the first two into sections.
    var endEntries = toolsMenu.children(".menu-end-action")
    var endDivider = $('<li class="divider menu-end-action" role="separator">')
    var groups = [toolsMenu, moreMenu].map(function(menu) {
      var heading = menu.children(".compact-menu-heading")
      var details = $("<details>", { name: "mobile-toolbar-section" })
      $("<summary>").text(heading.text()).appendTo(details)
      var list = $("<ul>").appendTo(details)
      var wrapper = $('<li class="mobile-menu-section">').append(details)
      var label = $('<li class="menu-group-label">').text(heading.text())
      heading.remove()
      return { menu: menu, entries: menu.children().not(endEntries), details: details, list: list, wrapper: wrapper, label: label }
    })
    function arrangeMenus() {
      $("#header .toolbar-dropdown.open > button").trigger("click")
      groups.forEach(function(group) {
        group.details.prop("open", false)
        if (compact.matches) {
          group.label.detach()
          group.entries.appendTo(group.list)
          group.wrapper.appendTo(toolsMenu)
        } else {
          group.wrapper.detach()
          toolsMenu.append(group.label, group.entries)
        }
      })
      toolsMenu.append(endDivider, endEntries)
      $("#id-tab-load-toaster").appendTo(compact.matches ? "#header" : "#menu-left > .load-action")
      $("#id-builder-tools").attr("aria-label", "Menu")
      $("#load-label").text("Load")
      $("#id-tab-btn-load").attr("aria-label", compact.matches ? "Load file" : "Load cartridge")
    }
    toolsMenu.on("click", "summary", function(event) {
      event.stopPropagation()
      if (!this.parentElement.open)
        toolsMenu.find("details").prop("open", false)
    })
    toolsMenu.parent().on("show.bs.dropdown", function() {
      if (!compact.matches) return
      groups.forEach(function(group) {
        group.details.prop("open", group.menu === toolsMenu)
      })
      toolsMenu.scrollTop(0)
    })
    arrangeMenus()
    compact.addEventListener("change", arrangeMenus)
    $("#id-webwigo-about").on("hidden.bs.modal", function() {
      $("#id-builder-tools").trigger("focus")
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
