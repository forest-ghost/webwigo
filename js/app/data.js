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

define(["text!app/tpl/data.html", "app/section"], function(source, setupSection) {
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

  return function setupData() {
    setupSection("data", SECTION_DATA, gwx => gwx.canSeeMedias(), function(panel, gwx) {
      const template = _.template(source)
      const files = gwx.getMediasList()
        .map(filename => ({ filename, kind: gwx.fileKind(filename) }))
        .filter(file => file.kind !== "other")
      // One even grid under a title. Each file gets its tile straight away,
      // so the tiles keep the cartridge's order while the pictures load.
      panel.html('<h2 class="std-title">Cartridge files <span></span></h2><div class="data-grid" role="list"></div>')
      panel.find(".std-title span").text(files.length)
      var grid = panel.find(".data-grid")
      files.forEach(function({ filename, kind }) {
        var tile = $(template({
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
    })
  }
})
