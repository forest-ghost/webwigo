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
  "text!app/tpl/info.html",
  "lib/m_rdr",
  "lib/m_url",
  "app/app0"
], function(T, mRDR, mURL, App) {

  function infoRows(gwx) {
    const rows = []
    if (mRDR.isRemote()) {
      const params = mURL.parse(mRDR.getHandle())
      rows.push(["Provider", params.cart_provider_name || "not specified"])
    } else {
      rows.push(["File", gwx.getCartFilename()])
    }
    if (gwx.getCartType() === gwx.TYPE_GWC) {
      const meta = gwx.getCartMetaData()
      rows.push(
        ["Cartridge", meta.name],
        ["Activity", meta.activity],
        ["Version", meta.version],
        ["Locationless", meta.locless ? "yes" : "no"],
        ["Author", meta.author],
        ["Player", gwx.getPlayerName()]
      )
    }

    const files = gwx.getMediasList()
    const counts = { code: 0, image: 0, sound: 0, other: 0 }
    for (const file of files) counts[gwx.fileKind(file)]++
    rows.push(["# of files", files.length + " (" + counts.code + " Lua, " +
      counts.image + " images, " + counts.sound + " sounds, " + counts.other + " others)"])
    return rows
  }

  var ViewInfo = Backbone.View.extend({
    el        : $("#id-tab-info-toaster"),
    template  : _.template(T),
    initialize: function() {
      // fullpage plugin event: section leave
      this.listenTo(App, "evt-app-on-section-leave", function() {
        this.hide()
      })

      // The card stands in the middle of the page. Its Close button, a
      // click outside it or Escape puts it away.
      var view = this
      this.$el.attr({ role: "dialog", "aria-labelledby": "id-info-title" })
      this.$el.on("click", ".info-close", function() { view.hide() })
      $(document).on("mousedown touchstart", function(event) {
        if (view.$el.is(":visible") && !$(event.target).closest("#id-tab-info-toaster, #id-tab-btn-info").length)
          view.hide()
      })
      $(document).on("keydown", function(event) {
        if (event.key === "Escape" && view.$el.is(":visible"))
          view.hide()
      })

      this.listenTo(mRDR, "evt-gwx-loaded", function() {
        this.rows = null
      })
    },
    render: function() {
      if (!this.rows) this.rows = infoRows(mRDR.getReader())
      this.$el.html(this.template({ rows: this.rows }))
      return this
    },
    toggle: function() {
      if (this.$el.is(":visible"))
        this.hide()
      else
        this.show()
    },
    show: function() {
      this.render()
      // On a desktop the card drops from under Tools, where its menu opens.
      var tools = document.querySelector("#header .toolbar-dropdown")
      var bounds = tools && tools.getBoundingClientRect()
      this.el.style.setProperty("--info-right", bounds && bounds.width ? Math.max(6, window.innerWidth - bounds.right) + "px" : "")
      this.$el.show()
    },
    hide: function() {
      this.$el.hide()
    },
  });

  // singleton
  var _instance;
  return function getViewInfo() {
    return (_instance = (_instance || new ViewInfo()))
  }
});
