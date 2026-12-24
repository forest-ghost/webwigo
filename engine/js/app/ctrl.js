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

  var ViewCtrl = Backbone.View.extend({
    el        : $("#menu-left"),
    events    : {
      "click #id-tab-btn-load, #id-load-another": function() {
        $("#header .toolbar-dropdown.open > .dropdown-toggle").dropdown("toggle")
        viewInfo.hide()
        // While the start card is showing it already offers the same loader,
        // so go straight to the file picker instead of opening a second one.
        var startShowing = $("#id-start-card").is(":visible")
        if (startShowing && !viewLoad.$el.is(":visible"))
          $("#id-load-loc-inp")[0].click()
        else
          viewLoad.toggle()
      },
      "click #id-tab-btn-reload": function() {
        if (!mEMU.isPlaying() || window.confirm("Restart this cartridge from the beginning? Your current progress will be lost."))
          viewLoad.reload()
      },
      "click #id-tab-btn-info": function() {
        $("#header .toolbar-dropdown.open > .dropdown-toggle").dropdown("toggle")
        viewLoad.hide()
        viewInfo.toggle()
      }
    },
    initialize: function() {
      const root = document.documentElement
      const theme = $("#id-dark-mode-toggle")
      const setDark = enabled => {
        root.setAttribute("data-theme", enabled ? "dark" : "light")
        theme.attr("aria-pressed", String(enabled))
      }
      try { setDark(localStorage.getItem("explorer-dark-mode") === "on") } catch {}
      theme.on("click", () => {
        const enabled = theme.attr("aria-pressed") !== "true"
        setDark(enabled)
        try { localStorage.setItem("explorer-dark-mode", enabled ? "on" : "off") } catch {}
      })
      $("#id-start").prop("hidden", false)
      $("#id-start-choose").on("click", () => {
        viewLoad.hide()
        $("#id-load-loc-inp")[0].click()
      })
      $("#header").on("show.bs.dropdown", function() {
        viewLoad.hide()
        viewInfo.hide()
      })

      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        $("#id-start").prop("hidden", true)
        // enable info button
        $("#id-tab-btn-info").removeClass("disabled").prop("disabled", false)

        // enable reload button depending on cartridge source (local/remote)
        $("#id-tab-btn-reload").toggleClass("disabled", mRDR.isRemote()).prop("disabled", mRDR.isRemote())
      })

      mEMU.SetupSaves()

    },
  });

  // singleton
  var _instance;
  return function getViewCtrl() {
    return (_instance = (_instance || new ViewCtrl()))
  }
});
