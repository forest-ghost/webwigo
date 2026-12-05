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
  "text!app/tpl/data.html",
  "lib/m_rdr",
  "app/app0"
], function(T, mRDR, App) {

  var ViewData = Backbone.View.extend({
    el        : $("#id-data"),
    template  : _.template(T),
    initialize: function() {
      var view = this
      var button = $("#id-tab-btn-data")
      button.on("click", function() {
        $.fn.fullpage.moveTo(SECTION_DATA)
      })
      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        this.$el.empty()
        this.reader = gwx.canSeeMedias() ? gwx : null
        this.rendered = false
        button.toggleClass("disabled", !this.reader).prop("disabled", !this.reader)
      })
      this.listenTo(App, "evt-app-on-section-loaded", function(anchor, index) {
        if (index !== SECTION_DATA)
          return
        if (!view.reader) {
          $.fn.fullpage.silentMoveTo(SECTION_HOME)
          return
        }
        if (!view.rendered) {
          view.rendered = true
          view.render(view.reader)
        }
      })
    },
    render: function(gwx) {
      var that = this
      var files = gwx.getMediasList().filter(function(filename) {
        return gwx.isCode(filename) || gwx.isImage(filename) || gwx.isSound(filename)
      })
      // One even grid under a title. Each file gets its tile straight away,
      // so the tiles keep the cartridge's order while the pictures load.
      this.$el.html('<h2 class="std-title">Cartridge files <span></span></h2><div class="data-grid" role="list"></div>')
      this.$el.find(".std-title span").text(files.length)
      var grid = this.$el.find(".data-grid")
      files.forEach(function(filename) {
        var kind = gwx.isCode(filename) ? "code" : gwx.isImage(filename) ? "image" : "sound"
        var tile = $(that.template({
          add     : kind,
          imagesrc: kind === "image" ? "" : "img/" + kind + ".png",
          filename: filename
        })).appendTo(grid)
        if (kind === "image") {
          gwx.getMediaData(filename, function(src) {
            tile.find("img").attr("src", src)
          })
        }
      })
      _.delay(function() {
        // data will be displayed: force a rebuild to get the scrollbar
        $.fn.fullpage.reBuild()
      }, 250)
      return this
    }
  });

  // A picture opens large over the page. A click anywhere or Escape closes it.
  function viewLarger(tile) {
    var src = tile.find("img").attr("src")
    if (!src)
      return
    var viewer = $('<div id="id-data-viewer" role="dialog" aria-modal="true" tabindex="-1"><figure><img alt=""><figcaption></figcaption></figure>' +
      '<button type="button" aria-label="Close"><i class="fa fa-times" aria-hidden="true"></i></button></div>')
    viewer.attr("aria-label", tile.attr("title")).find("img").attr("src", src)
    viewer.find("figcaption").text(tile.attr("title"))
    function close() {
      $(document).off("keydown.dataviewer")
      viewer.remove()
      tile.trigger("focus")
    }
    viewer.on("click", close).appendTo(document.body)
    $(document).on("keydown.dataviewer", function(event) {
      if (event.key === "Escape")
        close()
    })
    viewer.find("button").trigger("focus")
  }
  $(document).on("click", "#id-data .data-file-image .thumbnail", function() { viewLarger($(this)) })
  $(document).on("keydown", "#id-data .data-file-image .thumbnail", function(event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault()
      viewLarger($(this))
    }
  })

  // singleton
  var _instance;
  return function getViewData() {
    return (_instance = (_instance || new ViewData()))
  }
});
