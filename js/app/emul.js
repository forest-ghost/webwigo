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
  var lastViewport

  // A newly loaded cartridge brings the sheet back to its middle size.
  function resetPanel() {
    _emulvdlg.removeClass("mobile-player-hidden mobile-player-expanded")
    _emulvdlg.find(".mobile-player-toggle").attr("aria-expanded", true).text("Expand")
    fitEmulator()
  }

  function fitEmulator() {
    if (!_emulvdlg)
      return
    // The sheet layout, on a phone or as the desktop column, is not a window.
    var wide = !window.webwigoSheetLayout()
    var skin = document.documentElement.getAttribute("data-emulator-look")
    var viewport = [window.innerWidth, window.innerHeight, wide, skin].join("/")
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
      draggable: wide,
      resizable: wide,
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
      $(document).on("webwigo-emulator-skin", fitEmulator)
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
          // The page's own height. An iPhone reports window.innerHeight as
          // the part still showing, so it cannot tell a keyboard on its own;
          // the document's height stays put while the keyboard is up.
          var page = Math.max(window.innerHeight, document.documentElement.clientHeight)
          var scale = viewport.scale || 1
          var inset = Math.max(0, page - viewport.height - viewport.offsetTop)
          // Only an on-screen keyboard insets the page. Smaller differences are
          // browser bars settling and would leave a gap under the panel. An
          // iPhone may slide the page up by the keyboard's whole height, which
          // leaves no inset at all, so the keyboard is judged by the height
          // it takes and not by the inset. A zoomed page also shows less of
          // itself, which the scale takes back out.
          var height = viewport.height
          var keyboard = page - viewport.height * scale >= 60
          // The keyboard is up but the page has not been slid and the box
          // being typed in is already above it: leave everything exactly
          // where it is, so nothing on screen shifts.
          var field = document.activeElement
          var settled = keyboard && viewport.offsetTop < 1 && field && /^(INPUT|TEXTAREA)$/.test(field.tagName) &&
            field.getBoundingClientRect().bottom <= viewport.height * scale
          if (settled) {
            keyboard = false
            inset = 0
            height = page
          } else if (!keyboard) {
            inset = 0
            height = window.innerHeight
          }
          document.documentElement.style.setProperty("--webwigo-bottom-inset", inset + "px")
          document.documentElement.style.setProperty("--webwigo-visible-height", height + "px")
          // An iPhone slides the page up under its keyboard instead of
          // resizing it. The toolbar follows the part that is still showing,
          // and the field being typed in is brought above the keyboard.
          document.documentElement.style.setProperty("--webwigo-viewport-top", (keyboard ? Math.max(0, viewport.offsetTop) : 0) + "px")
          document.documentElement.classList.toggle("webwigo-keyboard-open", keyboard)
          if (keyboard)
            requestAnimationFrame(showFocusedField)
        }
        var showFocusedField = function() {
          var field = document.activeElement
          if (!field || !/^(INPUT|TEXTAREA)$/.test(field.tagName) || !$(field).closest("#emulator-panel").length)
            return
          var form = $(field).closest("form")[0] || field
          for (var box = form.parentElement; box && box !== document.body; box = box.parentElement) {
            if (box.scrollHeight <= box.clientHeight + 1 || !/auto|scroll/.test(getComputedStyle(box).overflowY))
              continue
            var frame = box.getBoundingClientRect()
            var target = form.getBoundingClientRect()
            if (target.bottom > frame.bottom - 12)
              box.scrollTop += target.bottom - frame.bottom + 12
            else if (target.top < frame.top + 12)
              box.scrollTop -= frame.top + 12 - target.top
          }
        }
        document.addEventListener("focusin", function() {
          setTimeout(updateVisibleArea, 100)
          setTimeout(updateVisibleArea, 400)
          // The keyboard can finish sliding the page after its last report.
          setTimeout(updateVisibleArea, 800)
          setTimeout(updateVisibleArea, 1400)
        })
        window.addEventListener("scroll", updateVisibleArea, { passive: true })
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
      this.listenTo(App, "evt-app-on-section-leave", function(srcidx, dstidx) {
        if (_emulvdlg) {
          if (srcidx == SECTION_HOME)
            _emulvdlg.hide()
          if (dstidx == SECTION_HOME)
            _emulvdlg.show()
        }
      })

      this.listenTo(mRDR, "evt-gwx-loaded", function() {
        if (_emulvdlg == undefined) {
          $("#id-emul").dialog({
            classes    : { "ui-dialog": "vdlg-margin-top emulator-dialog" },
            position   : { my: "right top", at: "right top+48", of: window },
            minWidth   : 0,
            // Escape belongs to the game's own lists and dialogs; it must not
            // close the Emulator, which has no way back short of a reload.
            closeOnEscape: false,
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
          // Every skin keeps one steady height; css/styles.css sizes data-view="steady".
          _emulvdlg = $("#id-emul").dialog("widget").attr({ id: "emulator-panel", "data-view": "steady" })

          var panel = _emulvdlg[0]
          new ResizeObserver(function() {
            var bounds = panel.getBoundingClientRect()
            document.documentElement.style.setProperty("--webwigo-player-sheet-height", bounds.height + "px")
            keepDesktopDialogInView(bounds)
            $(document).trigger("webwigo-sheet-resized")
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
          setupMobileSheet(_emulvdlg, panelButton)
          setupScrollCue(_emulvdlg)
          fitEmulator()
          mEMU.Create("#id-emul")
        }
        resetPanel()
        mEMU.Start()
        // Every skin names the cartridge in the title bar, as the Phone skin does.
        $("#id-emul").dialog("option", "title", mRDR.getReader().getCartMetaData().name || "Emulator")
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
