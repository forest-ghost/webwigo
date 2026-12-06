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

define([
  "lib/m_emu",
  "lib/m_rdr",
  "app/load" ,
  "app/info" ,
], function(mEMU, mRDR,  ViewLoad, ViewInfo) {

  var viewLoad = new ViewLoad()
  var viewInfo = new ViewInfo()

  function setupReloadTooltip() {
    var button = document.getElementById("id-toolbar-reload")
    var tooltip = document.getElementById("id-reload-tip")
    var action = button.parentElement
    var timer
    var holding = false
    var showedOnHold = false

    function hide() {
      clearTimeout(timer)
      tooltip.hidden = true
    }

    function showAfterDelay() {
      clearTimeout(timer)
      if (button.disabled || !tooltip.hidden)
        return
      timer = setTimeout(function() {
        if (button.disabled)
          return
        tooltip.hidden = false
        showedOnHold = holding
      }, 1000)
    }

    action.addEventListener("pointerenter", function(event) {
      if (event.pointerType === "mouse") showAfterDelay()
    })
    action.addEventListener("pointerleave", function(event) {
      if (event.pointerType === "mouse" && !button.matches(":focus-visible")) hide()
    })
    button.addEventListener("focus", function() {
      if (button.matches(":focus-visible")) showAfterDelay()
    })
    button.addEventListener("blur", hide)

    button.addEventListener("pointerdown", function(event) {
      if (!event.isPrimary || event.button !== 0)
        return
      hide()
      showedOnHold = false
      holding = event.pointerType === "touch" || event.pointerType === "pen"
      if (holding) showAfterDelay()
    })
    button.addEventListener("pointerup", function() {
      clearTimeout(timer)
      holding = false
    })
    button.addEventListener("pointercancel", function() {
      holding = false
      hide()
    })
    button.addEventListener("contextmenu", function(event) {
      if (holding) event.preventDefault()
    })
    button.addEventListener("click", function(event) {
      if (showedOnHold && (event.detail || event.pointerType === "touch" || event.pointerType === "pen")) {
        showedOnHold = false
        event.stopImmediatePropagation()
        event.preventDefault()
        return
      }
      hide()
    })
    document.addEventListener("pointerdown", function(event) {
      if (!action.contains(event.target)) hide()
    })
    document.addEventListener("keydown", function(event) {
      if (event.key !== "Escape")
        return
      if (!tooltip.hidden) {
        event.preventDefault()
        event.stopPropagation()
      }
      hide()
    }, true)
  }

  var ViewCtrl = Backbone.View.extend({
    el        : $("#menu-left"),
    events    : {
      "click #id-tab-btn-load, #id-load-another": function() {
        $("#header .toolbar-dropdown.open > .dropdown-toggle").dropdown("toggle")
        viewInfo.hide()
        // A phone's welcome card already has the one Choose file button, so
        // Load goes straight to the file chooser instead of a second panel.
        var card = document.getElementById("id-start-card")
        if (window.webwigoCompactScreen.matches && card && !card.hidden && card.offsetHeight)
          viewLoad.choose()
        else
          viewLoad.toggle()
      },
      "click #id-tab-btn-reload, #id-toolbar-reload": function() {
        if (!mEMU.isPlaying() || window.confirm("Reload this cartridge file and discard the current progress?"))
          viewLoad.reload()
      },
      "click #id-tab-btn-info": function() {
        $("#header .toolbar-dropdown.open > .dropdown-toggle").dropdown("toggle")
        viewLoad.hide()
        viewInfo.toggle()
      }
    },
    initialize: function() {
      setupReloadTooltip()
      $("#header").on("show.bs.dropdown", function() {
        viewLoad.hide()
        viewInfo.hide()
      })

      this.listenTo(mRDR, "evt-gwx-loaded", function() {
        // enable info button
        $("#id-tab-btn-info").removeClass("disabled").prop("disabled", false)

        // enable reload button depending on cartridge source (local/remote)
        $("#id-tab-btn-reload, #id-toolbar-reload").toggleClass("disabled", mRDR.isRemote()).prop("disabled", mRDR.isRemote())
      })

      window.addEventListener("beforeunload", function(event) {
        if (mEMU.isPlaying()) {
          event.preventDefault()
          event.returnValue = true
        }
      })
      var query = new URLSearchParams(window.location.search)
      if (query.has("cart_url") || query.has("cart_type"))
        viewLoad.load(window.location.search)
    },
  });

  // singleton
  var _instance;
  return function getViewCtrl() {
    return (_instance = (_instance || new ViewCtrl()))
  }
});
