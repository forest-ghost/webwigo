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

// First-visit directions: a corner card, numbered steps and a drop target
// that appears while a file is dragged over the window.
define([
  "lib/m_emu",
  "lib/m_rdr",
  "lib/m_gps",
  "app/load"
], function(mEMU, mRDR, mGPS, ViewLoad) {

  var LAYOUTS = ["all", "card", "steps", "drop"]
  var LAYOUT_KEY = "webwigo-start-layout"
  var STEPS_KEY = "webwigo-start-steps"

  function stored(key) {
    try { return localStorage.getItem(key) } catch (error) { return null }
  }

  function store(key, value) {
    try {
      if (value === null) localStorage.removeItem(key)
      else localStorage.setItem(key, value)
    } catch (error) {}
  }

  var ViewStart = Backbone.View.extend({
    el: $("#id-start"),
    events: {
      "click #id-start-choose, .start-step-action": function() {
        ViewLoad().choose()
      },
      "click #id-start-steps-close": function() {
        store(STEPS_KEY, "off")
        this.stepsOff = true
        this.update()
      },
      "click #id-start-layout-btn": function() {
        this.toggleMenu($("#id-start-layout-menu").prop("hidden"))
      },
      "click #id-start-layout-menu button": function(event) {
        store(STEPS_KEY, null)
        this.stepsOff = false
        this.setLayout(event.currentTarget.value)
        this.toggleMenu(false)
        $("#id-start-layout-btn").trigger("focus")
      },
      "keydown #id-start-layout": function(event) {
        if (event.key === "Escape" && !$("#id-start-layout-menu").prop("hidden")) {
          this.toggleMenu(false)
          $("#id-start-layout-btn").trigger("focus")
        }
      }
    },
    initialize: function() {
      var that = this
      this.loaded = false
      this.playing = false
      this.moved = false
      this.stepsOff = stored(STEPS_KEY) === "off"
      this.setLayout(LAYOUTS.indexOf(stored(LAYOUT_KEY)) < 0 ? "all" : stored(LAYOUT_KEY))
      this.el.hidden = false

      this.listenTo(mRDR, "evt-gwx-loaded", function() {
        this.loaded = true
        this.playing = this.moved = false
        this.update()
      })
      this.listenTo(mEMU, "evt-emu-cartridge-playing", function() {
        this.playing = true
        this.moved = false
        this.playingSince = Date.now()
        this.update()
      })
      this.listenTo(mEMU, "evt-emu-started evt-emu-stopped", function() {
        this.playing = this.moved = false
        this.update()
      })
      this.listenTo(mGPS, "evt-gps-set-player-location", function() {
        // The cartridge places the player when it starts. Later moves are the user's.
        if (this.playing && !this.moved && Date.now() - this.playingSince > 1000) {
          this.moved = true
          this.update()
        }
      })

      $(document).on("pointerdown", function(event) {
        if (!$(event.target).closest("#id-start-layout").length)
          that.toggleMenu(false)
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
    setLayout: function(layout) {
      this.layout = layout
      store(LAYOUT_KEY, layout)
      this.$("#id-start-layout-menu button").each(function() {
        $(this).attr("aria-checked", this.value === layout)
      })
      this.update()
    },
    toggleMenu: function(open) {
      $("#id-start-layout-menu").prop("hidden", !open)
      $("#id-start-layout-btn").attr("aria-expanded", open)
    },
    update: function() {
      var showCard = !this.loaded && (this.layout === "all" || this.layout === "card")
      var showSteps = !this.stepsOff && !this.moved && (this.layout === "all" || this.layout === "steps")
      var current = !this.loaded ? "load" : !this.playing ? "play" : "move"
      var order = ["load", "play", "move"]
      $("#id-start-card").prop("hidden", !showCard)
      $("#id-start-steps").prop("hidden", !showSteps)
      this.$("#id-start-steps li").each(function() {
        var index = order.indexOf(this.getAttribute("data-step"))
        var state = index < order.indexOf(current) ? "done" : index === order.indexOf(current) ? "current" : "todo"
        this.setAttribute("data-state", state)
        if (state === "current") this.setAttribute("aria-current", "step")
        else this.removeAttribute("aria-current")
      })
      this.$(".start-step-action").prop("hidden", this.loaded || showCard)
    }
  })

  // singleton
  var _instance
  return function getViewStart() {
    return (_instance = (_instance || new ViewStart()))
  }
})
