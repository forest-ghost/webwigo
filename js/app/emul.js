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
  "app/app0",
  "app/mobile",
  "app/cue"
], function(mEMU, mRDR, App, setupMobileSheet, setupScrollCue) {

  // emulator state (running = true / stopped = false)
  var _is_running = false

  // emulator window (dialog)
  var _emulvdlg   = undefined

  var desktopSize = { width: 400, height: null }
  // "steady" keeps one height whatever is on screen; "grow" wraps the contents.
  var viewMode = "steady"
  var lastVisibleMode = "steady"
  var lastViewport

  function setViewMode(mode) {
    viewMode = mode
    if (mode !== "map")
      lastVisibleMode = mode
    _emulvdlg.attr("data-view", mode).removeClass("mobile-player-hidden mobile-player-expanded")
    _emulvdlg.find(".mobile-player-toggle").attr("aria-expanded", true).text("Expand")
    _emulvdlg.find(".emulator-view-select").val(mode)
    $("#emulator-restore").prop("hidden", mode !== "map")
    fitEmulator()
  }

  function fitEmulator() {
    if (!_emulvdlg || viewMode === "map")
      return
    // The sheet layout, on a phone or as the desktop column, is not a window.
    var wide = !window.webwigoSheetLayout()
    var skin = document.documentElement.getAttribute("data-emulator-look")
    var viewport = [window.innerWidth, window.innerHeight, wide, viewMode === "full", skin].join("/")
    // 60px lines the window up with the map controls beside it.
    var floats = wide && 60
    if (viewport === lastViewport)
      return
    lastViewport = viewport
    var height = desktopSize.height ? Math.min(desktopSize.height, window.innerHeight - 60) : "auto"
    _emulvdlg.css("--desktop-player-height", height === "auto" ? "" : height + "px")
    $("#id-emul").dialog("option", {
      width: Math.min(desktopSize.width, Math.max(0, window.innerWidth - 24)),
      height: wide ? height : "auto",
      maxHeight: Math.max(120, window.innerHeight - 60),
      draggable: wide && viewMode !== "full",
      resizable: wide && viewMode !== "full",
      // Every skin floats clear of the menu and the edge; css/looks.css has the matching gap below.
      position: { my: "right top", at: floats ? "right-12 top+" + floats : "right top+48", of: window, collision: "fit" }
    })
  }

  function keepDesktopDialogInView(bounds) {
    if (!_emulvdlg.is(".ui-draggable:not(.ui-draggable-dragging, .ui-resizable-resizing)") ||
        !$("#id-emul").is(":visible") || bounds.bottom <= window.innerHeight - 12)
      return
    var top = Math.max($("#header").outerHeight(), window.innerHeight - bounds.height - 12)
    _emulvdlg.offset({ top: window.scrollY + top })
  }

  // toggle play/stop button
  function _toggle_playstop(fl) {
    $("#menu-left").toggleClass("cartridge-running", !fl)
    $("#id-tab-btn-playstop").removeClass("disabled").prop("disabled", false)
      .attr("aria-label", fl ? "Play cartridge" : "Stop cartridge")

    $("#id-tab-btn-playstop i")
      .attr("title", fl ? "Play cartridge from the beginning" : "Stop and reset the current run")
      .toggleClass("fa-stop" , ! fl)
      .toggleClass("fa-play-circle" ,   fl)
  }

  var ViewEmul = Backbone.View.extend({
    el        : $("#menu-left"),
    events    : {
      "click #emulator-restore button": function() {
        setViewMode(lastVisibleMode)
        _emulvdlg.find(".emulator-view-select").trigger("focus")
      },
      "click #id-tab-btn-playstop, #id-stop-cartridge": function() {
        $.fn.fullpage.moveTo(SECTION_HOME)
        if (_is_running) {
          mEMU.Stop()
        } else {
          mEMU.Play()
        }
      },
    },
    initialize: function() {
      this.listenTo(App, "evt-app-on-window-resize", fitEmulator)
      // The Emulator window cannot be put away while a message, an input or
      // the poster is waiting, and comes back if one arrives.
      $(document).on("webwigo-game-locked", function(event, locked) {
        if (!_emulvdlg)
          return
        _emulvdlg.find('.emulator-view-select option[value="map"]').prop("disabled", locked)
        if (locked && viewMode === "map")
          setViewMode(lastVisibleMode)
      })
      // Phone, GPS and Atlas have no View menu, so they keep the steady height.
      $(document).on("webwigo-emulator-skin", function(event, skin) {
        if (!_emulvdlg)
          return
        if (skin !== "default" && viewMode !== "steady") {
          lastVisibleMode = "steady"
          setViewMode("steady")
        }
        fitEmulator()
      })
      $(document).on("webwigo-mobile-layout", function() {
        if (!_emulvdlg)
          return
        lastViewport = null
        // Leave the sheet's sizes behind when going back to a window.
        _emulvdlg.removeClass("mobile-player-hidden mobile-player-expanded")
        fitEmulator()
      })
      if (window.visualViewport) {
        var viewport = window.visualViewport
        var updateVisibleArea = function() {
          var inset = Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)
          // Only an on-screen keyboard insets the page. Smaller differences are
          // browser bars settling and would leave a gap under the panel.
          var height = viewport.height
          if (inset < 60) {
            inset = 0
            height = window.innerHeight
          }
          document.documentElement.style.setProperty("--webwigo-bottom-inset", inset + "px")
          document.documentElement.style.setProperty("--webwigo-visible-height", height + "px")
        }
        viewport.addEventListener("resize", updateVisibleArea)
        viewport.addEventListener("scroll", updateVisibleArea)
        // iOS does not always report the keyboard closing, so measure again.
        document.addEventListener("focusout", function() {
          setTimeout(updateVisibleArea, 100)
          setTimeout(updateVisibleArea, 500)
        })
        updateVisibleArea()
      }
      // fullpage plugin event: section leaved = hide/show emulator dialog
      this.listenTo(App, "evt-app-on-section-leave", function(srcidx, dstidx, direction) {
        if (_emulvdlg) {
          if (srcidx == SECTION_HOME)
            _emulvdlg.hide()
          if (dstidx == SECTION_HOME)
            _emulvdlg.show()
        }
      })

      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        if (_emulvdlg == undefined) {
          $("#id-emul").dialog({
            classes    : { "ui-dialog": "vdlg-margin-top emulator-dialog" },
            position   : { my: "right top", at: "right top+48", of: window },
            minWidth   : 0,
            width      : Math.min(400, Math.max(0, window.innerWidth - 24)),
            maxHeight  : Math.max(120, window.innerHeight - 60),
            dragStop: function() {
              requestAnimationFrame(function() { keepDesktopDialogInView(_emulvdlg[0].getBoundingClientRect()) })
            },
            resizeStop: function(event, ui) {
              var height = ui.size.height + (_emulvdlg.outerHeight() - _emulvdlg.height())
              desktopSize = { width: _emulvdlg.outerWidth(), height: height }
              _emulvdlg.css("--desktop-player-height", height + "px")
            },
            title      : "Emulator"
          }).dialogExtend({
            titlebar   : "transparent",
            closable   : false,
            minimizable: false
          })
          _emulvdlg = $("#id-emul").dialog("widget").attr("id", "emulator-panel")

          var panel = _emulvdlg[0]
          new ResizeObserver(function() {
            var bounds = panel.getBoundingClientRect()
            document.documentElement.style.setProperty("--webwigo-player-sheet-height", bounds.height + "px")
            keepDesktopDialogInView(bounds)
          }).observe(panel, { box: "border-box" })

          var panelButton = $('<button type="button" class="mobile-player-toggle" aria-controls="id-emul" aria-expanded="true">Expand</button>')
          _emulvdlg.find(".ui-dialog-titlebar").append(panelButton)
          var mapButton = $('<button type="button" class="mobile-view-map" aria-controls="id-emul" aria-label="View map"><i class="fa fa-map-o" aria-hidden="true"></i> Map</button>')
            .appendTo(_emulvdlg.find(".ui-dialog-titlebar"))
            .on("click", function() {
              if (_emulvdlg.hasClass("mobile-locked"))
                return
              _emulvdlg.removeClass("mobile-player-expanded").addClass("mobile-player-hidden")
              panelButton.attr("aria-expanded", false).text("Show player").trigger("focus")
            })
          panelButton.on("click", function() {
            var wasExpanded = _emulvdlg.hasClass("mobile-player-expanded")
            var wasHidden = _emulvdlg.hasClass("mobile-player-hidden")
            // An open message or input cannot be put away: go back to the middle size.
            if (wasExpanded && _emulvdlg.hasClass("mobile-locked")) {
              _emulvdlg.removeClass("mobile-player-expanded")
              panelButton.text("Expand")
              return
            }
            _emulvdlg.toggleClass("mobile-player-expanded", !wasExpanded && !wasHidden)
              .toggleClass("mobile-player-hidden", wasExpanded)
            panelButton.attr("aria-expanded", !wasExpanded)
              .text(wasExpanded ? "Show player" : wasHidden ? "Expand" : "Hide player")
            if (wasHidden && mapButton.is(":visible"))
              mapButton.trigger("focus")
          })
          $('<label class="emulator-view-control">View <span class="caret" aria-hidden="true"></span></label>')
            .appendTo(_emulvdlg.find(".ui-dialog-titlebar"))
            .append($('<select class="emulator-view-select" aria-label="Emulator view"><option value="steady">Steady height</option><option value="grow">Grow</option><option value="full">Full height</option><option value="map">Map only</option></select>')
              .on("change", function() {
                setViewMode(this.value)
                if (viewMode === "map") $("#emulator-restore button").trigger("focus")
              }))
          setupMobileSheet(_emulvdlg, panelButton)
          setupScrollCue(_emulvdlg)
          fitEmulator()
          mEMU.Create("#id-emul")
        }
        setViewMode(lastVisibleMode)
        mEMU.Start()
        $.fn.fullpage.moveTo(SECTION_HOME)
      })

      this.listenTo(mEMU, "evt-emu-starting evt-emu-cartridge-playing", function() {
        _is_running = true
        _toggle_playstop(false)
      })

      this.listenTo(mEMU, "evt-emu-started", function() {
        _is_running = false
        _toggle_playstop(true)
      })

      this.listenTo(mEMU, "evt-emu-stopped", function() {
        mEMU.Start()
      })
    }
  });

  // singleton
  var _instance;
  return function getViewEmul() {
    return (_instance = (_instance || new ViewEmul()))
  }
});
