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

// First-visit directions: a corner card until a cartridge is loaded, a drop
// target while a file is dragged over the window, and one tip on the player
// marker after Play that goes away for good once the player has been moved.
define([
  "lib/m_emu",
  "lib/m_rdr",
  "lib/m_gps",
  "app/load",
  "app/prefs"
], function(mEMU, mRDR, mGPS, ViewLoad, prefs) {

  var TIP_KEY = "webwigo-move-tip"

  var ViewStart = Backbone.View.extend({
    el: $("#id-start"),
    events: {
      "click #id-start-choose": function() {
        ViewLoad().choose()
      }
    },
    initialize: function() {
      this.loaded = false
      this.playing = false
      this.moved = prefs.get(TIP_KEY) === "seen"
      this.el.hidden = false
      this.update()

      // Choose file already worked while WebWigo was loading (startup.js).
      if (window.webwigoTakeEarlyChoice(function(file) { ViewLoad().loadFile(file) }))
        mEMU.Preload()

      this.listenTo(mRDR, "evt-gwx-loaded", function() {
        this.loaded = true
        this.playing = false
        this.update()
      })
      this.listenTo(mEMU, "evt-emu-cartridge-playing", function() {
        this.playing = true
        this.playingSince = Date.now()
        this.update()
      })
      this.listenTo(mEMU, "evt-emu-started evt-emu-stopped", function() {
        this.playing = false
        this.update()
      })
      this.listenTo(mGPS, "evt-gps-set-player-location", function() {
        // The cartridge places the player when it starts. Later moves are the user's.
        if (this.playing && !this.moved && Date.now() - this.playingSince > 1000) {
          this.moved = true
          prefs.set(TIP_KEY, "seen")
          this.update()
        }
      })

      var depth = 0
      function hasFiles(event) {
        var types = event.originalEvent.dataTransfer && event.originalEvent.dataTransfer.types
        return !!types && Array.prototype.indexOf.call(types, "Files") >= 0
      }
      function showDrop(on) {
        $("#id-start-drop").prop("hidden", !on)
      }
      $(window).on("dragenter", function(event) {
        if (!hasFiles(event)) return
        event.preventDefault()
        depth++
        showDrop(true)
      }).on("dragover", function(event) {
        if (hasFiles(event)) event.preventDefault()
      }).on("dragleave", function(event) {
        if (!hasFiles(event)) return
        depth = Math.max(0, depth - 1)
        if (!depth) showDrop(false)
      }).on("drop", function(event) {
        if (!hasFiles(event)) return
        event.preventDefault()
        depth = 0
        showDrop(false)
        var file = event.originalEvent.dataTransfer.files[0]
        if (file && (!mEMU.isPlaying() || window.confirm("Load this cartridge and discard the current progress?")))
          ViewLoad().loadFile(file)
      })
    },
    update: function() {
      $("#id-start-card").prop("hidden", this.loaded)
      $(document).trigger("webwigo-player-tip", [this.playing && !this.moved])
    }
  })

  // singleton
  var _instance
  return function getViewStart() {
    return (_instance = (_instance || new ViewStart()))
  }
})
