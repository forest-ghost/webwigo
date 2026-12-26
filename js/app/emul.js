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

  function desktopWidth() {
    return Math.min(desktopSize.width, Math.max(0, window.innerWidth - 24))
  }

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
    // A phone held sideways has no room for a floating window: there it is
    // a column down the right edge, as tall as the page (css/polish.css).
    var short = wide && window.matchMedia("(max-height: 480px) and (pointer: coarse)").matches
    var viewport = [window.innerWidth, window.innerHeight, wide, skin, short].join("/")
    // 60px lines the window up with the map controls beside it.
    var floats = wide && !short && 60
    if (viewport === lastViewport)
      return
    lastViewport = viewport
    document.documentElement.toggleAttribute("data-short-window", short)
    if (short) {
      var bar = $("#header").outerHeight() || 48
      _emulvdlg.css("--desktop-player-height", "")
      $("#id-emul").dialog("option", {
        width: Math.min(400, Math.round(window.innerWidth * .48)),
        height: window.innerHeight - bar,
        maxHeight: window.innerHeight - bar,
        draggable: false,
        resizable: false,
        position: { my: "right top", at: "right top+" + bar, of: window, collision: "none" }
      })
      $(document).trigger("webwigo-short-window")
      return
    }
    var width = desktopWidth()
    // The desktop sheet overrides the phone's full width in CSS. Keep it
    // aligned with the window even after the user has resized the window.
    if (document.documentElement.getAttribute("data-desktop-layout") === "sheet")
      document.documentElement.style.setProperty("--webwigo-game-column", width + "px")
    var height = wide && desktopSize.height ? Math.min(desktopSize.height, window.innerHeight - 60) : "auto"
    _emulvdlg.css("--desktop-player-height", height === "auto" ? "" : height + "px")
    $("#id-emul").dialog("option", {
      width: width,
      height: height,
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
          // only the part still showing, so the document's height is used to
          // tell an on-screen keyboard from browser bars settling.
          var page = Math.max(window.innerHeight, document.documentElement.clientHeight)
          // A keyboard (or a zoomed page) changes nothing here: the layout is
          // left exactly as it was, so the toolbar and panel never move while
          // an answer is typed. Answer boxes sit near the top of the panel,
          // clear of the keyboard, so nothing needs to follow it.
          if (page - viewport.height * (viewport.scale || 1) >= 60)
            return
          document.documentElement.style.setProperty("--webwigo-bottom-inset", "0px")
          document.documentElement.style.setProperty("--webwigo-visible-height", window.innerHeight + "px")
        }
        viewport.addEventListener("resize", updateVisibleArea)
        // iOS does not always report the keyboard closing, so measure again.
        document.addEventListener("focusout", function() {
          setTimeout(updateVisibleArea, 100)
          setTimeout(updateVisibleArea, 500)
          // An iPhone can leave the page a little way down after its keyboard
          // closes, which showed the next question lower than it belongs.
          // The page itself never scrolls, so its resting place is the top.
          setTimeout(function() {
            if (!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName) && (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop)) {
              window.scrollTo(0, 0)
              document.body.scrollTop = 0
            }
          }, 120)
        })
        // Add ?kbdebug to the address to see what the phone reports while the
        // keyboard opens. It shows numbers only and changes nothing.
        if (/[?&]kbdebug\b/.test(location.search)) {
          var readout = $('<pre id="id-kbdebug" style="position:fixed;left:4px;bottom:4px;z-index:99999;margin:0;padding:4px 6px;font:11px/1.3 monospace;background:rgba(0,0,0,.8);color:#fff;border-radius:6px;pointer-events:none"></pre>').appendTo(document.body)
          var peak = ""
          var report = function() {
            var header = document.getElementById("header").getBoundingClientRect()
            var now = "inner " + window.innerHeight + " doc " + document.documentElement.clientHeight +
              "\nvv h " + Math.round(viewport.height) + " top " + Math.round(viewport.offsetTop) + " pageTop " + Math.round(viewport.pageTop) + " scale " + (viewport.scale || 1).toFixed(2) +
              "\nscrollY " + Math.round(window.scrollY) + " bodyTop " + Math.round(document.body.getBoundingClientRect().top) + " header " + Math.round(header.top)
            if (viewport.offsetTop > 1 || window.scrollY > 1 || Math.abs(header.top) > 1)
              peak = now
            readout.text(now + (peak ? "\n-- when moved --\n" + peak : ""))
          }
          setInterval(report, 100)
        }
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
            width      : desktopWidth(),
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
          var lastSheet = null
          var still = window.matchMedia("(prefers-reduced-motion: reduce)")
          new ResizeObserver(function() {
            var bounds = panel.getBoundingClientRect()
            document.documentElement.style.setProperty("--webwigo-player-sheet-height", bounds.height + "px")
            keepDesktopDialogInView(bounds)
            $(document).trigger("webwigo-sheet-resized")
            // The phone sheet glides from its old height to the new one. It
            // is already laid out at the new size, so it starts shifted by
            // the difference; while it comes down, a block of its own colour
            // follows underneath so the map does not show through.
            var sheet = window.webwigoCompactScreen.matches && $(panel).is(":visible") &&
              document.documentElement.getAttribute("data-mobile-layout") === "sheet"
            var by = sheet && lastSheet !== null ? Math.round(bounds.height - lastSheet) : 0
            lastSheet = sheet ? bounds.height : null
            if (Math.abs(by) < 40 || still.matches || !panel.animate)
              return
            panel.getAnimations().forEach(function(animation) {
              if (animation.id === "sheet-glide")
                animation.cancel()
            })
            var from = { transform: "translateY(" + by + "px)" }
            if (by < 0)
              from.boxShadow = "0 " + -by + "px 0 0 " + getComputedStyle(panel).backgroundColor
            var timing = { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)" }
            panel.animate([from, { transform: "translateY(0)" }], timing).id = "sheet-glide"
            // The tabs along the bottom edge stay where they are meanwhile.
            var tabs = panel.querySelector(".mobile-category-bar")
            if (tabs && tabs.offsetHeight)
              tabs.animate([{ transform: "translateY(" + -by + "px)" }, { transform: "translateY(0)" }], timing)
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
            // The poster always fills the sheet; Play is the way on.
            if ($("#id-emul > #id-splashscreen:not([hidden])").length)
              return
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

      this.listenTo(mEMU, "evt-emu-cartridge-playing", function() {
        const title = mRDR.getReader().getCartMetaData().name || "Emulator"
        $("#id-emul").dialog("option", "title", title)
        $("#id-mainscreen .wig-home-title").text(title)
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
