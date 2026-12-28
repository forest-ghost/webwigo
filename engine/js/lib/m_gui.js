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
  "lib/m_wig",
  "lib/m_gps",
  "lib/m_scr",
  "lib/m_tpl",
  "lib/m_completion",
  "lib/m_field_view",
  "lib/m_fleet",
], function(mWIG, mGPS, mSCR, mTPL, completion, fieldView, fleet) {

  var _this = {}
  var cartridgeName = ""
  var perform
  var categoryIcons = ["", "map-marker", "eye", "briefcase", "tasks"]

  $(document).on("webwigo-close-browsing", function() {
    mSCR.Hide(mSCR.LEVEL_3RD)
    mSCR.Hide(mSCR.LEVEL_2ND)
  })

  const tabIcons = ["",
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M12 21.5 C12 21.5 5 15 5 9.6 C5 5.8 8.1 3 12 3 C15.9 3 19 5.8 19 9.6 C19 15 12 21.5 12 21.5 Z"/><circle cx="12" cy="9.6" r="2.6"/></svg>',
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M2 12 C5 6.8 8.5 5 12 5 C15.5 5 19 6.8 22 12 C19 17.2 15.5 19 12 19 C8.5 19 5 17.2 2 12 Z"/><circle cx="12" cy="12" r="3"/></svg>',
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M6 9 L18 9 L19.5 20 L4.5 20 Z M9 9 C9 4.5 15 4.5 15 9"/></svg>',
    '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round"><path d="M4 7 L6 9 L9.5 5.5 M13 7 L20 7 M4 16 L6 18 L9.5 14.5 M13 16 L20 16"/></svg>'
  ]

  // Shows "Scroll for more" under a message or the cartridge's start screen
  // while text is cut off below, and marks the body .wig-more-below so that
  // its last visible line fades out (css/polish.css).
  function watchScrollCue(object, body) {
    var cue = object.find(".wig-message-more")[0]
    if (!body || !cue)
      return
    function updateCue() {
      if (!body.isConnected) {
        observer.disconnect()
        return
      }
      // Include the cue's space when deciding whether the entire text fits.
      var fits = body.scrollHeight <= body.clientHeight + cue.offsetHeight + 1
      var atEnd = body.scrollHeight - body.scrollTop - body.clientHeight <= 1
      cue.hidden = fits || atEnd
      body.classList.toggle("wig-more-below", !cue.hidden)
    }
    // Showing the cue resizes the observed body. Defer the write past WebKit's resize delivery.
    var observer = new ResizeObserver(() => requestAnimationFrame(updateCue))
    observer.observe(body)
    // Text that wraps differently after a resize changes the height inside.
    Array.prototype.forEach.call(body.children, function(child) { observer.observe(child) })
    body.addEventListener("scroll", updateCue, { passive: true })
    body.addEventListener("load", updateCue, true)
    object.one("remove", function() { observer.disconnect() })
  }

  function updateCategoryBar() {
    var panel = $("#id-emul").parent()
    var bar = panel.children(".mobile-category-bar")
    if (!bar.length) {
      bar = $('<nav class="mobile-category-bar" aria-label="Cartridge categories"></nav>').appendTo(panel)
      for (var i = LOCATIONSCREEN; i <= TASKSCREEN; i++) {
        var tab = $('<button type="button"></button>').attr("data-category", i).appendTo(bar)
        $("<i aria-hidden='true'>").addClass("fa fa-" + categoryIcons[i]).html(tabIcons[i]).appendTo(tab)
        $("<span>").text(_screens[i].name).appendTo(tab)
      }
      bar.on("click", "button", function() {
        var category = Number(this.dataset.category)
        var playerHidden = panel.hasClass("mobile-player-hidden")
        var listOpen = !playerHidden && $("#id-listscreen:not([hidden])").attr("data-category") == category
        if (playerHidden) panel.removeClass("mobile-player-hidden")
        mSCR.Hide(mSCR.LEVEL_3RD)
        if (listOpen) mSCR.Hide(mSCR.LEVEL_2ND)
        else ListScreen(category)
      })
    }
  }

  //
  // utility routine to replace <br> by spaces in a string (for ellipsis)
  //
  function nobr(s) {
    return s.toString().replace(/<br>/gi, " ")
  }

  function ShowLuaMsg(typ, msg) {
    var data = {
      typ: typ,
      msg: msg
    }
    var gobj = {
      object: $(_.template(mTPL.luamsg)(data)),
      level : mSCR.LEVEL_ERR,
      update: null,
      onshow: function() {
        $("#id-lua-notice-ok").click(function() { mSCR.Hide(gobj) })
      }
    }
    mSCR.Show(gobj)
  }

  _this.ShowSplashScreen = function(gwx) {
    var meta = gwx.getCartMetaData()
    cartridgeName = meta.name || ""
    var data = {
      id       : "id-splashscreen",
      name     : meta.name        ,
      activity : meta.activity    ,
      version  : meta.version     ,
      author   : meta.author      ,
      company  : meta.company     ,
      desc     : mTPL.richText(meta.desc)    ,
      locdesc  : mTPL.richText(meta.locdesc) ,
      locless  : meta.locless     ,
      location : meta.location
    }
    var gobj = {
      object: $(_.template(mTPL.splash)(data)),
      level : mSCR.LEVEL_INI,
      update: null,
      onshow: function() {
        _this.trigger("evt-gui-splash-ready", gobj.object[0])

        watchScrollCue(gobj.object, gobj.object.find("#id-splashscreen-description")[0])

        MainScreen()

        $("#id-splashscreen-play").click(function(event) {
          _this.trigger("evt-gui-play")
        })
        $("#id-splashscreen-cancel").click(function() {
          _this.trigger("evt-gui-cancel-start")
        })
      }
    }
    mSCR.Show(gobj)
  }

  _this.HideSplashScreen = function() {
    mSCR.Hide(mSCR.LEVEL_INI)
  }

  _this.ShowStartupError = function(message) {
    ShowLuaMsg("error", message)
  }

  _this.ShowRuntimeNotice = function(type, message, looseSource) {
    message = message.replace(/^\[string "input"\]:\d+:\s*/, "")
    if (looseSource && /module '[^']+' not found/.test(message))
      message += "\nTo load a cartridge with helper Lua files, put them together in a GWZ archive."
    ShowLuaMsg(type, message)
  }

  _this.SetStarting = function(message) {
    var starting = Boolean(message)
    $("#id-prompt-mode").prop("disabled", starting)
    $("#id-splashscreen-play").prop("disabled", starting)
      .attr("aria-label", starting ? message : "Play")
      .attr("title", starting ? message : "Play")
      .find("i").toggle(!starting)
    // Only the spinner shows; the step name stays in the label for screen readers.
    $("#id-splashscreen-play span").text("").prop("hidden", !starting)
    $("#id-splashscreen-cancel").prop("hidden", !starting).toggle(starting)
  }

  function closeAfterAction(screen, action) {
    if (screen.actionPending)
      return
    screen.actionPending = true
    action().then(function() { mSCR.Hide(screen) }, function() { screen.actionPending = false })
  }

  function respondToPopup(popup, callback, value) {
    closeAfterAction(popup, function() { return perform(callback, value, popup.promptId) })
  }

  /**
    * Displays an InputBox.
    *
    * @public
    * @memberof module:mGUI#
    * @method   GetInput
    * @param    {string} txt     - message to display
    * @param    {number} media   - media identifier to display
    * @param    {string} type    - InputBox type (MultipleChoice or Text)
    * @param    {array } choices - list of choices
    * @param    {string} [zoneName] - name of the zone that prompted the input
    */
  function GetInput(txt, media, type, choices, zoneName, promptId) {
    retireInlinePrompt()
    var data = {
      id      : "id-getinput",
      heading : zoneName || cartridgeName,
      media   : media        ,
      txt     : mTPL.richText(txt),
      type    : type         ,
      choices : choices
    }
    var gobj = {
      object: $(_.template(mTPL.inpbox)(data)),
      promptId,
      level : mSCR.LEVEL_TOP,
      update: null,
      onshow: function() {
        mTPL.setimage(data)

        if (type == "MultipleChoice") {
          choices.forEach(function(choice, index) {
            $("#id-getinput-choice-"+(index+1)).click(function() {
              respondToPopup(gobj, "answer", choice)
            })
          })
        } else {
          $("#id-getinput-form").on("submit", function(event) {
            event.preventDefault()
            respondToPopup(gobj, "answer", $("#id-getinput-value").val())
          })
        }

        $("#id-getinput-back").click(function() {
          respondToPopup(gobj, "answer", "<cancelled>")
        })
        gobj.object.on("keydown", function(event) {
          if (event.key === "Escape") {
            event.stopPropagation()
            respondToPopup(gobj, "answer", "<cancelled>")
          }
        })
      },
      onvisible: function() {
        gobj.object.find("input, button").first().trigger("focus")
      }
    }

    mSCR.Show(gobj)
  }

  /**
    * Displays a MessageBox.
    *
    * @public
    * @memberof module:mGUI#
    * @method   MessageBox
    * @param    {string} txt   - message to display
    * @param    {number} media - media identifier to display
    * @param    {string} btn1  - button1 text
    * @param    {string} btn2  - button2 text
    * @param    {string} [zoneName] - name of the zone that showed the message
    */
  function MessageBox(text, media, btn1, btn2, zoneName, promptId, copies = 1, video) {
    retireInlinePrompt()
    if (inlineMessage(text, media, btn1, btn2, promptId, copies)) return
    var data = {
      id    : "id-messagebox",
      copies,
      heading : zoneName || cartridgeName,
      media : media          ,
      text  : mTPL.richText(text),
      btn1  : btn1           ,
      btn2  : btn2
    }
    var gobj = {
      object: $(_.template(mTPL.msgbox)(data)),
      promptId,
      level : mSCR.LEVEL_TOP,
      update: null,
      onshow: function() {
        watchScrollCue(gobj.object, gobj.object.find(".wig-message-body")[0])
        mTPL.setimage(data)

        window.skins.message(gobj.object[0], video)
        var buttons = [ btn1, btn2 ]
        _this.trigger("evt-gui-message-ready", gobj.object[0], promptId)
        for(var i = 0 ; i < buttons.length ; i++) {
          if (buttons[i]) {
            var button = i+1
            $("#id-messagebox-button-"+button).on("click", { id: button }, function(event) {
              respondToPopup(gobj, "button", String(event.data.id))
            })
          }
        }
      },
      onvisible: function() {
        gobj.object.find("button").first().trigger("focus")
      }
    }
    mSCR.Show(gobj)
  }

  /**
    * Displays the specified screen. The list of screens is the following:
    *   MAINSCREEN      = 0
    *   LOCATIONSCREEN  = 1
    *   ITEMSCREEN      = 2
    *   INVENTORYSCREEN = 3
    *   TASKSCREEN      = 4
    *   DETAILSCREEN    = 5
    *
    * @public
    * @memberof module:mGUI#
    * @method   ShowScreen
    * @param    {number} idxScreen  - screen identifier (0..5)
    * @param    {number=} idxObject - object identifier (for DETAILSCREEN)
    */
  function ShowScreen(idxScreen, idxObject) {
    switch(idxScreen) {
      case MAINSCREEN     :
        mSCR.Clear(mSCR.LEVEL_3RD)
        mSCR.Clear(mSCR.LEVEL_2ND)
        break
      case LOCATIONSCREEN :
      case ITEMSCREEN     :
      case INVENTORYSCREEN:
      case TASKSCREEN     :
        mSCR.Clear(mSCR.LEVEL_3RD)
        ListScreen(idxScreen)
        break
      case DETAILSCREEN   :
        if (window.skins.showHub(idxObject)) { ShowScreen(MAINSCREEN); return }
        var objidx = Number(idxObject)
        var detailScreens = [INVENTORYSCREEN, TASKSCREEN, ITEMSCREEN, LOCATIONSCREEN]
        for(var i = 0 ; i < detailScreens.length ; i++) {
          var screenidx = detailScreens[i]
          if (__itembyobjidx(_screens[screenidx].items, objidx) !== undefined) {
            DetailScreen(screenidx, objidx, false, false)
            return
          }
        }
        console.debug("ERROR: ShowScreen", idxScreen, idxObject, "= item not found!")
        break
      default:
        console.debug("ERROR: ShowScreen", idxScreen, "UNKNOWN")
    }
  }

  var openingFromMap = false
  // A zone opened by the player runs the cartridge's tap action (OnClick), and
  // the message it shows goes inside the zone page instead of over it.
  var openZoneByUser = false
  var inlineFor = null
  var pendingInline = null
  function retireInlinePrompt() {
    if (!pendingInline) return
    pendingInline.observer.disconnect()
    pendingInline.box.addClass("answered").find(".zone-message-actions").remove()
    pendingInline = null
  }
  function inlineMessage(text, media, btn1, btn2, promptId, copies) {
    var page = $("#id-detailscreen:not([hidden])")
    if (!inlineFor || Date.now() > inlineFor.until || !page.length || Number(page.attr("data-objidx")) !== inlineFor.objidx)
      return false
    inlineFor.until = Date.now() + 3000
    page.find(".zone-message").remove()
    var box = $('<section class="zone-message" role="status"></section>')
    if (media != null) {
      var img = $('<img class="zone-message-img" alt="">')
      box.append(img)
      mWIG.getImage(media, function(src) { img.attr("src", src) })
    }
    box.append($('<div class="wig-text"></div>').html(mTPL.richText(text)))
    var actions = $('<div class="zone-message-actions"></div>').appendTo(box)
    var count = $('<span class="wig-prompt-copies"></span>').text(copies + " matching notices").prop("hidden", copies <= 1).appendTo(actions)
    // If the player leaves this zone page, its pending reply still needs a control.
    var observer = new MutationObserver(function() {
      if (box[0].isConnected || pendingInline?.box !== box) return
      inlineFor = null
      MessageBox(text, media, btn1, btn2, cartridgeName, promptId, parseInt(count.text(), 10))
    })
    observer.observe(page[0].parentNode, {childList: true})
    pendingInline = {box, observer}
    var answered = false
    ;[btn1, btn2].forEach(function(label, i) {
      if (!label) return
      $('<button type="button" class="wig-btn"></button>').text(label).appendTo(actions).on("click", function() {
        if (answered) return
        answered = true
        box.addClass("answered")
        perform("button", String(i + 1), promptId).then(function() {
          if (pendingInline?.box === box) retireInlinePrompt()
        }, function() { answered = false; box.removeClass("answered") })
      })
    })
    var head = page.children(".zone-head")
    if (head.length) box.insertAfter(head)
    else box.insertBefore(page.children(".wig-text").first())
    return true
  }
  _this.NavigateTo = function(targetId) {
    var panel = $("#id-emul").closest(".emulator-dialog")
    panel.removeClass("mobile-player-hidden")
    openingFromMap = true
    openZoneByUser = true
    ShowScreen(DETAILSCREEN, targetId)
    openingFromMap = false
    openZoneByUser = false
  }

  var MAINSCREEN      = 0
  var LOCATIONSCREEN  = 1
  var ITEMSCREEN      = 2
  var INVENTORYSCREEN = 3
  var TASKSCREEN      = 4
  var DETAILSCREEN    = 5

  var _screens = [
    { name: undefined  , if0name: undefined              , items: undefined },
    { name: "Locations", if0name: "(Nowhere to go)"      , items: []        },
    { name: "You see"  , if0name: "(Nothing of interest)", items: []        },
    { name: "Inventory", if0name: "(No items)"           , items: []        },
    { name: "Tasks"    , if0name: "(No new tasks)"       , items: []        },
    { name: undefined  , if0name: undefined              , items: undefined }
  ]

  function MainScreen(name) {
    var gobj = {
      object: $(_.template(mTPL.main_0)({ id : "id-mainscreen", name: name || cartridgeName })),
      level : mSCR.LEVEL_1ST,
      update: function() {
        updateCategoryBar()
        $("#id-mainscreen-items").empty()
        for(var i = LOCATIONSCREEN ; i <= TASKSCREEN ; i++) {
          var lst = function(v) {
            var r = []
            for(var i = 0 ; (i < v.items.length) ; i++) {
              if (! v.items[i].complete)
                r.push(v.items[i].name)
            }
            return r
          }
          var scr  = _screens[i]
          var data = {
            id      : "id-mainscreen-items-"+i,
            name    : scr.name                ,
            if0name : scr.if0name             ,
            items   : lst(scr)
          }
          $("#id-mainscreen-items").append(_.template(mTPL.main_i)(data))

          $("#"+data.id).on("click", { screenidx: i }, function(event) {
            if (_screens[event.data.screenidx].items.length > 0)
              ListScreen(event.data.screenidx)
          })

        }
      },
    }

    mSCR.Show(gobj)
  }

  function needrouting(screenidx, item) {
    return screenidx === LOCATIONSCREEN
  }

  // Foundation already supplies nearest-first order. Reapply its object
  // number tie break only when one point differs by floating-point noise.
  function nearbyOrder(items) {
    function samePoint(a, b) {
      return Number.isFinite(a.distance) && Number.isFinite(b.distance) &&
        Math.abs(a.distance - b.distance) <= 1e-6 &&
        Number.isFinite(a.location?.lat) && Number.isFinite(b.location?.lat) &&
        Number.isFinite(a.location?.lng) && Number.isFinite(b.location?.lng) &&
        Math.abs(a.location.lat - b.location.lat) <= 1e-8 &&
        Math.abs(a.location.lng - b.location.lng) <= 1e-8
    }

    // Compare against the first row so a chain of near ties cannot
    // swallow a real difference. Never mutate the engine's catalog.
    let rows = items
    for (let start = 0; start < items.length;) {
      let end = start + 1
      let ordered = true
      while (end < items.length && samePoint(items[start], items[end])) {
        if (items[end].idx < items[end - 1].idx) ordered = false
        end++
      }
      if (!ordered) {
        if (rows === items) rows = items.slice()
        const tied = items.slice(start, end).sort((a, b) => a.idx - b.idx)
        for (let i = start; i < end; i++) rows[i] = tied[i - start]
      }
      start = end
    }
    return rows
  }

  // Reconcile every catalog, including updates while another screen is open.
  // Use the latest objects for details and commands. Reset clears the screen's
  // items, so IDs are never carried over to a different adventure.
  function orderNearby(previous, items) {
    if (!items.length || items.some(item => !Number.isInteger(item.idx))) return items
    const remaining = new Map(items.map(item => [item.idx, item]))
    if (remaining.size !== items.length) return items
    if (!previous.length) return nearbyOrder(items)
    const rows = []
    for (const {idx} of previous) {
      if (remaining.has(idx)) {
        rows.push(remaining.get(idx))
        remaining.delete(idx)
      }
    }
    return remaining.size ? rows.concat(nearbyOrder([...remaining.values()])) : rows
  }

  function nearbyRows() {
    let previous = []
    return function(items) {
      if (!items.length || items.some(item => !Number.isInteger(item.idx)) ||
          new Set(items.map(item => item.idx)).size !== items.length) {
        previous = []
        return items
      }
      const rows = items
      // Preserve the actual buttons (including focus and pending taps) if
      // nothing used by the row template or the click handler changed.
      if (rows.length === previous.length && rows.every((item, i) => {
        const old = previous[i]
        return item.idx === old.idx && item.name === old.name && item.description === old.description &&
          item.icon === old.icon && item.complete === old.complete && item.clickable === old.clickable
      })) return null
      previous = rows.map(({idx, name, description, icon, complete, clickable}) =>
        ({idx, name, description, icon, complete, clickable}))
      return rows
    }
  }

  //
  // @private
  // Generic function used to display the locations, you see, inventory or
  // tasks screens
  // @param   screenidx
  //
  function ListScreen(screenidx) {
    const nearby = screenidx === ITEMSCREEN ? nearbyRows() : null
    var gobj = {
      object: $(_.template(mTPL.list_0)({ id: "id-listscreen", category: screenidx, title: _screens[screenidx].name })),
      level : mSCR.LEVEL_2ND,
      update: function() {
        var items = _screens[screenidx].items
        if (nearby) {
          items = nearby(items)
          if (items === null) return
        }
        if (items.length > 0) {
          // remove all items
          $("#id-listscreen-items").empty()
          for(var i = 0 ; i < items.length ; i++) {
            var item = items[i]
            var data = {
              id          : "id-listscreen-items-"+i,
              name        : item.name               ,
              fallbackIcon: categoryIcons[screenidx],
              icon        : item.icon               ,
              desc        : screenidx === LOCATIONSCREEN ? "" : mTPL.richText(nobr(item.description)) ,
              complete    : item.complete           ,
              needrouting : needrouting(screenidx, item)  ,
              inside      : item.inside,
              distance    : item.distance           ,
              bearing     : item.bearing
            }
            if (screenidx === LOCATIONSCREEN) {
              // Measured from the latest GPS fix, not the cartridge's last refresh.
              var now = mTPL.live(item)
              data.inside = now.inside; data.distance = now.distance; data.bearing = now.bearing
              data.heading = Number(mTPL.heading())
            }
            $("#id-listscreen-items").append(_.template(mTPL.list_i)(data))
            mTPL.seticon(data)
            mTPL.setrouting(data, mTPL.routxs)
            $("#"+data.id).on("click", { objidx: item.idx, clickable: item.clickable }, function(event) {
              if (screenidx === LOCATIONSCREEN) {
                openZoneByUser = true
                DetailScreen(screenidx, event.data.objidx, false, false)
                openZoneByUser = false
                return
              }
              DetailScreen(screenidx, event.data.objidx, false, false)
              if (event.data.clickable) perform("click", String(event.data.objidx)).catch(function() {})
            })
          }
        } else {
          if (window.matchMedia("(max-width:700px), (max-height:480px) and (pointer:coarse)").matches)
            $("#id-listscreen-items").text(_screens[screenidx].if0name)
          else mSCR.Hide(gobj)
        }
      },
      onshow: function() {
        $("#id-listscreen-back").click(function(event) {
          mSCR.Hide(gobj)
        })
      }
    }

    mSCR.Show(gobj)
  }

  // Each GPS fix updates the distance on the Locations rows in place.
  function refreshRowDistances() {
    rowRefresh = 0
    if (!$("#id-listscreen[data-category='" + LOCATIONSCREEN + "']:not([hidden])").length) return
    _screens[LOCATIONSCREEN].items.forEach(function(item, i) {
      var now = mTPL.live(item)
      mTPL.setrouting({id:"id-listscreen-items-"+i, needrouting:true, inside:now.inside, distance:now.distance, bearing:now.bearing, heading:Number(mTPL.heading())}, mTPL.routxs)
    })
  }
  // The phone's compass reports many times a second; one redraw a frame is enough.
  var rowRefresh = 0
  function queueRowRefresh() { if (!rowRefresh) rowRefresh = requestAnimationFrame(refreshRowDistances) }
  document.addEventListener("explorer-gps-fix", queueRowRefresh)
  document.addEventListener("explorer-heading", queueRowRefresh)

  function __itembyobjidx(items, objidx) {
    for(var i = 0 ; i < items.length ; i++) {
      if (items[i].idx === objidx)
        return items[i]
    }
    return undefined
  }

  //
  // @private
  // @desc Displays the details of an object
  // @param   screenidx locations, you see, inventory or tasks
  // @param   itemidx   item clicked
  // @param   cmdwith   indicates which screen to display:
  //    false: commands
  //    >0   : targets associated to the "use with" command
  // @param   cmdidx    command idx
  //
  function DetailScreen(screenidx, objidx, cmdwith, cmdidx) {
    // Opened from a pin on the map: closing it goes back to the map.
    var fromMap = openingFromMap
    openingFromMap = false
    var tapZone = openZoneByUser && screenidx === LOCATIONSCREEN && !cmdwith
    openZoneByUser = false
    function _back(gobj, screenidx, cmdwith) {
      mSCR.Hide(gobj)
      if (fromMap && ! cmdwith && window.webwigoCompactScreen && window.webwigoCompactScreen.matches) {
        $("#id-emul").closest(".emulator-dialog").removeClass("mobile-player-expanded").addClass("mobile-player-hidden")
        return
      }
      if (! cmdwith) {
        var scr = _screens[screenidx]
        if (scr.items.length > 0)
          ListScreen(screenidx)
      }
    }
    var item = __itembyobjidx(_screens[screenidx].items, objidx)
    var data = {
      id          : "id-detailscreen"     ,
      idx         : objidx,
      category    : screenidx,
      media       : undefined             ,
      name        : undefined             ,
      desc        : undefined             ,
      needrouting : screenidx === LOCATIONSCREEN,
      distance    : undefined             ,
      bearing     : undefined
    }
    data.icon = categoryIcons[screenidx]
    if (item != undefined)
      data.media = item.media

    var gobj = {
      object: $(_.template(mTPL.dtl__0)(data)),
      level : mSCR.LEVEL_3RD,
      update: function() {
        var item = __itembyobjidx(_screens[screenidx].items, objidx)
        if (item != undefined) {
          data.media    = item.media
          data.name     = item.name
          data.desc     = item.description
          data.distance = item.distance
          data.bearing  = item.bearing

          mTPL.setimage(data)
          $("#"+data.id+"-name").text(data.name)
          $("#"+data.id+"-task-state").text(item.complete ? "Complete" : "Incomplete")
          $("#"+data.id+"-desc").html(mTPL.richText(data.desc))
          data.inside = item.inside
          data.routable = needrouting(screenidx, item)
          $("#"+data.id+"-empty").prop("hidden", Boolean(data.media || data.desc))
          mTPL.setcompass(data)

          if (cmdwith) {
            DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, gobj)
          } else {
            DetailScreen_updateCommands(screenidx, objidx, gobj)
            if (screenidx === INVENTORYSCREEN) window.skins.detail(gobj.object[0], item, fieldView, fleet)
          }
        } else {
          console.log("DetailScreen.update = item is undefined -> back")
          _back(gobj, screenidx, cmdwith)
        }
      },
      onshow: function() {
        mTPL.setimage(data)

        $("#id-detailscreen-ok").click(function(event) {
          _back(gobj, screenidx, cmdwith)
        })
      }
    }

    var commands = gobj.object.find("#id-detailscreen-items")[0]
    handleCommandTaps(commands)
    watchCommandScroll(commands)
    mSCR.Show(gobj)
    gobj.object.attr("data-objidx", objidx)
    if (screenidx === LOCATIONSCREEN && !cmdwith) $(document).trigger("webwigo-zone-shown", [objidx])
    if (tapZone) {
      var tapped = __itembyobjidx(_screens[screenidx].items, objidx)
      if (tapped && tapped.clickable) {
        inlineFor = {objidx: objidx, until: Date.now() + 3000}
        perform("click", String(objidx)).catch(function() {})
      }
    }
  }

  // Keep the list native for swipes, wheels and the keyboard. Phones often
  // hide native scrollbars even when more commands are available.
  function watchCommandScroll(list) {
    if (!window.ResizeObserver || !window.PointerEvent) return
    var box = list.parentElement
    var track = box.querySelector(".wig-command-track")
    if (!track) return
    var thumb = track.firstElementChild
    var grab = 0
    var travel = 0
    var range = 0

    function position() {
      if (!range) return
      var fraction = Math.max(0, Math.min(1, list.scrollTop / range))
      thumb.style.transform = "translateY(" + travel * fraction + "px)"
    }
    function measure() {
      if (!list.isConnected) {
        resize.disconnect()
        changes.disconnect()
        return
      }
      // Instrument and game layouts can deliberately let commands flow out.
      var visible = list.clientHeight > 0 && list.scrollHeight > list.clientHeight &&
        getComputedStyle(list).overflowY === "auto"
      box.classList.toggle("has-scrollbar", visible)
      if (!visible) {
        range = 0
        list.removeAttribute("tabindex")
        return
      }
      list.tabIndex = 0
      range = list.scrollHeight - list.clientHeight
      var height = track.clientHeight
      var size = Math.min(height - 8, Math.max(24, height * list.clientHeight / list.scrollHeight))
      travel = height - size
      thumb.style.height = size + "px"
      position()
    }
    // The list's height stays capped when a cartridge replaces its commands.
    var frame
    function schedule() {
      if (!frame) frame = requestAnimationFrame(function() {
        frame = null
        measure()
      })
    }
    var resize = new ResizeObserver(schedule)
    var changes = new MutationObserver(schedule)
    resize.observe(list)
    changes.observe(list, { childList: true })
    list.addEventListener("scroll", position, { passive: true })

    function drag(event) {
      if (!event.isPrimary || !track.hasPointerCapture(event.pointerId) || !travel) return
      var offset = event.clientY - track.getBoundingClientRect().top - grab
      list.scrollTop = range * offset / travel
    }
    track.addEventListener("pointerdown", function(event) {
      if (!event.isPrimary || event.button !== 0) return
      event.preventDefault()
      grab = event.target === thumb ? event.clientY - thumb.getBoundingClientRect().top : thumb.offsetHeight / 2
      track.setPointerCapture(event.pointerId)
      drag(event)
    })
    track.addEventListener("pointermove", drag)
    // WebKit can retarget a rail tap to the command that just scrolled into
    // view. Pointer events already handled the scroll, so suppress that click.
    track.addEventListener("touchend", function(event) {
      if (event.cancelable) event.preventDefault()
    }, { passive: false })
  }

  // A fast swipe can leave a browser fling open after the list has stopped
  // moving. The next tap then ends the fling without producing a click.
  function handleCommandTaps(list) {
    if (!list || !("onscrollend" in list)) return
    var lastMove = null
    var tap = null
    function cancel() { tap = null }
    list.addEventListener("scroll", function() {
      cancel()
      lastMove = performance.now()
    }, { passive: true })
    list.addEventListener("scrollend", function() { lastMove = null })
    list.addEventListener("touchstart", function(event) {
      cancel()
      // Leave normal taps and touches that stop moving content to the browser.
      if (lastMove === null || performance.now() - lastMove < 100 || event.touches.length !== 1) return
      var button = event.target.closest("button:enabled")
      if (button && list.contains(button))
        tap = { button: button, start: event.touches[0], time: event.timeStamp }
    }, { passive: true })
    list.addEventListener("touchmove", cancel, { passive: true })
    list.addEventListener("touchcancel", cancel)
    list.addEventListener("touchend", function(event) {
      var hit = tap
      cancel()
      if (!hit || event.defaultPrevented || !event.cancelable || event.touches.length ||
          event.timeStamp - hit.time > 500 || !list.contains(hit.button)) return
      var end = event.changedTouches[0]
      if (end.identifier !== hit.start.identifier ||
          Math.hypot(end.clientX - hit.start.clientX, end.clientY - hit.start.clientY) > 8 ||
          !hit.button.contains(document.elementFromPoint(end.clientX, end.clientY))) return
      // Replace only this tap's compatibility click, using the existing handler.
      event.preventDefault()
      hit.button.click()
    }, { passive: false })
  }

  function visibleCommandTargets(cmd) {
    return cmd.targets.filter(function(target) {
      return cmd.withall ||
        __itembyobjidx(_screens[ITEMSCREEN].items, target.ref) !== undefined ||
        __itembyobjidx(_screens[INVENTORYSCREEN].items, target.ref) !== undefined
    })
  }

  function DetailScreen_updateCommands(screenidx, objidx, obj) {
    $("#id-detailscreen-items").empty()
    var item = __itembyobjidx(_screens[screenidx].items, objidx)
    for(var i = 0 ; i < item.commands.length ; i++) {
      var cmd = item.commands[i]
      if (cmd.enabled) {
        var hasTargets = cmd.cmdwith && visibleCommandTargets(cmd).length > 0
        var data = {
          id      : "id-detailscreen-items-"+i,
          text    : cmd.text                  ,
          cmdwith : cmd.cmdwith               ,
          targets : hasTargets
        }
        $("#id-detailscreen-items").append(_.template(mTPL.dtl__i)(data))
        if (cmd.cmdwith) {
          if (hasTargets) {
            $("#"+data.id).on("click", { cmdidx: cmd.idx }, function(event) {
              DetailScreen(screenidx, objidx, true, event.data.cmdidx)
            })
          }
        } else {
          $("#"+data.id).on("click", { objidx: objidx, cmdidx: cmd.idx }, function(event) {
            ExecuteCommand(obj, event.data.objidx, event.data.cmdidx, false)
          })
        }
      }
    }
  }

  function DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, obj) {
    $("#id-detailscreen-items").empty()
    var cmd = __itembyobjidx(_screens[screenidx].items, objidx).commands[cmdidx-1]
    visibleCommandTargets(cmd).forEach(function(target, i) {
      var data = {
        id      : "id-detailscreen-items-"+i,
        text    : target.name               ,
        cmdwith : false                     ,
        targets : true
      }
      $("#id-detailscreen-items").append(_.template(mTPL.dtl__i)(data))
      $("#"+data.id).on("click", function() {
        ExecuteCommand(obj, objidx, cmdidx, target.idx)
      })
    })
  }

  function ExecuteCommand(screen, objidx, cmdidx, tgtidx) {
    closeAfterAction(screen, function() {
      return perform("invoke", JSON.stringify([objidx, cmdidx, tgtidx === false ? -1 : tgtidx]))
    })
  }

  _this.Reset = function() {
    window.skins.reset()
    retireInlinePrompt()
    inlineFor = null
    for(var i = LOCATIONSCREEN ; i <= TASKSCREEN ; i++)
      _screens[i].items = []
    mSCR.Clear()
    $("#id-emul-status").empty().prop("hidden", true)
    completion.clear()
  }

  _this.HideCompletion = completion.clear
  _this.ShowCompletion = function() {
    completion.show(cartridgeName)
  }

  _this.Create = function(emudiv, dispatch) {
    perform = dispatch
    mSCR.Create(emudiv)
    $(emudiv).prepend(completion.notice)
    $(emudiv).append('<p id="id-emul-status" class="wig-text" role="status" hidden></p>')

    _this.listenTo(mWIG, "evt-wig-refresh-objects", function(obj) {
      _screens[LOCATIONSCREEN ].items = obj.zones
      _screens[ITEMSCREEN     ].items = orderNearby(_screens[ITEMSCREEN].items, obj.items)
      _screens[INVENTORYSCREEN].items = window.skins.catalog(obj.inven, (id, cmd, target = -1) =>
        perform("invoke", JSON.stringify([id, cmd, target])), (id, cb) => mWIG.getImage(id, cb), mGPS, id => ShowScreen(DETAILSCREEN, id))
      _screens[TASKSCREEN     ].items = obj.tasks

      mSCR.Update()
    })

    _this.listenTo(mWIG, "evt-wig-getinput evt-wig-messagebox", () => document.querySelector(".compass-sheet[open]")?.close())
    _this.listenTo(mWIG, "evt-wig-getinput", GetInput)
    _this.listenTo(mWIG, "evt-wig-messagebox", MessageBox)

    _this.listenTo(mWIG, "evt-wig-status-text", function(text) {
      $("#id-emul-status").html(mTPL.richText(text)).prop("hidden", !text)
    })

    _this.listenTo(mWIG, "evt-wig-showscreen", function(idxScreen, idxObject) {
      ShowScreen(idxScreen, idxObject)
    })
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
