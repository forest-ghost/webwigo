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
  "lib/m_engine",
  "lib/m_wig",
  "lib/m_gps",
  "lib/m_scr",
  "lib/m_tpl",
  "lib/m_field_view",
  "lib/m_progress",
  "lib/m_fleet",
], function(engine, mWIG, mGPS, mSCR, mTPL, fieldView, progress, fleet) {

  var _this = {}
  var categoryIcons = ["", "map-marker", "eye", "briefcase", "tasks"]

  // The phone sheet's X closes a list, or a detail with its list, in one go.
  $(document).on("webwigo-close-browsing", function() {
    mSCR.Hide(mSCR.LEVEL_3RD)
    mSCR.Hide(mSCR.LEVEL_2ND)
  })

  // A zone's pin on the map opens that zone's details, if Locations lists it.
  $(document).on("webwigo-open-zone", function(event, objidx, result) {
    objidx = Number(objidx)
    // A message or question waiting for an answer stays in front.
    if ($("#id-messagebox:visible, #id-getinput:visible").length)
      return
    if (__itembyobjidx(_screens[LOCATIONSCREEN].items, objidx) === undefined)
      return
    result.opened = true
    mSCR.Clear(mSCR.LEVEL_3RD)
    DetailScreen(LOCATIONSCREEN, objidx, false, false)
  })

  function updateCategoryBar() {
    var panel = $("#id-emul").parent()
    var bar = panel.children(".mobile-category-bar")
    if (!bar.length) {
      bar = $('<nav class="mobile-category-bar" aria-label="Cartridge categories"></nav>').appendTo(panel)
      for (var i = LOCATIONSCREEN; i <= TASKSCREEN; i++) {
        var tab = $('<button type="button"></button>').attr("data-category", i).appendTo(bar)
        $("<i aria-hidden='true'>").addClass("fa fa-" + categoryIcons[i]).appendTo(tab)
        $("<span>").text(_screens[i].name).appendTo(tab)
      }
      bar.on("click", "button", function() {
        var category = Number(this.dataset.category)
        var playerHidden = panel.hasClass("mobile-player-hidden")
        var listOpen = !playerHidden && $("#id-listscreen:not([hidden])").attr("data-category") == category
        if (playerHidden) panel.find(".mobile-player-toggle").click()
        mSCR.Hide(mSCR.LEVEL_3RD)
        if (listOpen) mSCR.Hide(mSCR.LEVEL_2ND)
        else ListScreen(category)
      })
    }
  }

  // Shows "Scroll for more" under a scrolling body until its end is reached.
  function watchScrollCue(screen, body) {
    var cue = screen.find(".wig-message-more")[0]
    function updateCue() {
      if (!body.isConnected) {
        observer.disconnect()
        return
      }
      // Include the cue's space when deciding whether everything fits.
      var fits = body.scrollHeight <= body.clientHeight + cue.offsetHeight + 1
      var atEnd = body.scrollHeight - body.scrollTop - body.clientHeight <= 2
      cue.hidden = fits
      // At the end the cue only fades out. Taking its space away as well
      // would resize the body under the reader and make the screen shake.
      cue.style.visibility = atEnd ? "hidden" : ""
      // The text fades out at the bottom only while more of it is below.
      body.classList.toggle("wig-more-below", !fits && !atEnd)
    }
    var observer = new ResizeObserver(updateCue)
    observer.observe(body)
    body.addEventListener("scroll", updateCue, { passive: true })
    body.addEventListener("load", updateCue, true)
    screen.one("remove", function() { observer.disconnect() })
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
    var data = {
      id       : "id-splashscreen",
      media    : meta.media       ,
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
      prepare: function() { return mTPL.preload(data.media) },
      update: null,
      onshow: function() {
        watchScrollCue(gobj.object, gobj.object.find("#id-splashscreen-description")[0])

        mTPL.setimage(data)

        MainScreen(data.name)

        $("#id-splashscreen-play").click(function() {
          _this.trigger("evt-gui-play")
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

  _this.SetStarting = function(starting) {
    $("#id-splashscreen-play").prop("disabled", starting)
      .attr("aria-label", starting ? "Loading" : "Play")
      .attr("title", starting ? "Loading" : "Play")
      .find("i").toggle(!starting)
    $("#id-splashscreen-play span").prop("hidden", !starting)
  }

  function closeAfterAction(screen, action) {
    if (screen.actionPending)
      return
    screen.actionPending = true
    action().then(function() { mSCR.Hide(screen) })
  }

  // The id says which message or question is answered, so the engine can
  // ignore an answer to one that another has already replaced.
  function respondToPopup(popup, callback, id, value) {
    closeAfterAction(popup, function() { return engine.perform(callback, value, id) })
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
    * @param    {number} id      - the engine's number for this question
    */
  function GetInput(txt, media, type, choices, zoneName, id) {
    var data = {
      id      : "id-getinput",
      heading : zoneName || "",
      media   : media        ,
      txt     : mTPL.richText(txt),
      type    : type         ,
      choices : choices.map(label => _.unescape(label))
    }
    var gobj = {
      object: $(_.template(mTPL.inpbox)(data)),
      level : mSCR.LEVEL_TOP,
      prepare: function() { return mTPL.preload(data.media) },
      update: null,
      onshow: function() {
        mTPL.setimage(data)
        // A question always opens at its top, whatever was scrolled before.
        $("#id-emul").scrollTop(0)
        gobj.object.scrollTop(0)

        if (type == "MultipleChoice") {
          choices.forEach(function(choice, index) {
            $("#id-getinput-choice-"+(index+1)).click(function() {
              respondToPopup(gobj, "answer", id, choice)
            })
          })
        } else {
          $("#id-getinput-form").on("submit", function(event) {
            event.preventDefault()
            respondToPopup(gobj, "answer", id, $("#id-getinput-value").val())
          })
        }

        $("#id-getinput-back").click(function() {
          respondToPopup(gobj, "answer", id, "<cancelled>")
        })
        gobj.object.on("keydown", function(event) {
          if (event.key === "Escape") {
            event.stopPropagation()
            respondToPopup(gobj, "answer", id, "<cancelled>")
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
    * @param    {number} id    - the engine's number for this message
    */
  function MessageBox(text, media, btn1, btn2, zoneName, id) {
    var data = {
      id    : "id-messagebox",
      heading : zoneName || "",
      media : media          ,
      text  : mTPL.richText(text),
      btn1  : btn1           ,
      btn2  : btn2
    }
    var gobj = {
      object: $(_.template(mTPL.msgbox)(data)),
      level : mSCR.LEVEL_TOP,
      prepare: function() { return mTPL.preload(data.media) },
      update: null,
      onshow: function() {
        watchScrollCue(gobj.object, gobj.object.find(".wig-message-body")[0])
        mTPL.setimage(data, fieldView.message)

        var buttons = [ btn1, btn2 ]
        for(var i = 0 ; i < buttons.length ; i++) {
          if (buttons[i]) {
            var button = i+1
            $("#id-messagebox-button-"+button).on("click", { id: button }, function(event) {
              respondToPopup(gobj, "button", id, String(event.data.id))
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
  function ShowScreen(idxScreen, idxObject, detail) {
    _screens[DETAILSCREEN].items = []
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
        var objidx = Number(idxObject)
        var detailScreens = [INVENTORYSCREEN, TASKSCREEN, ITEMSCREEN, LOCATIONSCREEN]
        for(var i = 0 ; i < detailScreens.length ; i++) {
          var screenidx = detailScreens[i]
          if (__itembyobjidx(_screens[screenidx].items, objidx) !== undefined) {
            DetailScreen(screenidx, objidx, false, false)
            return
          }
        }
        // A cartridge can request a detail that is outside all four lists.
        // Keep it separate and discard it at the next screen request.
        if (detail && detail.idx === objidx) {
          _screens[DETAILSCREEN].items = [detail]
          DetailScreen(DETAILSCREEN, objidx, false, false)
        }
        break
      default:
        console.debug("ERROR: ShowScreen", idxScreen, "UNKNOWN")
    }
  }

  var MAINSCREEN      = 0
  var LOCATIONSCREEN  = 1
  var ITEMSCREEN      = 2
  var INVENTORYSCREEN = 3
  var TASKSCREEN      = 4
  var DETAILSCREEN    = 5

  var _screens = [
    { name: undefined  , if0name: undefined              , items: undefined },
    { name: "Locations", if0name: "Nowhere to go"        , items: []        },
    { name: "You see"  , if0name: "Nothing of interest"  , items: []        },
    { name: "Inventory", if0name: "No items"             , items: []        },
    { name: "Tasks"    , if0name: "No new tasks"         , items: []        },
    { name: undefined  , if0name: undefined              , items: undefined }
  ]

  // The Phone skin shows the main menu as a phone's home screen with two
  // pages: app tiles, then the category list. Every cartridge starts on the
  // tiles; after that the page in view is kept while the game runs, so
  // coming back from a list lands on the same page.
  function homeScreen(object) {
    var _homePage = 0
    var pages = object.find(".wig-home-pages")
    var dots  = object.find(".wig-home-dots button")
    var restoring = false
    function current() {
      var width = pages[0].clientWidth
      return width ? Math.round(pages[0].scrollLeft / width) : _homePage
    }
    function mark(page) {
      _homePage = page
      dots.each(function(i) { $(this).attr("aria-current", i === page ? "true" : null) })
    }
    function show(page, smooth) {
      pages[0].scrollTo({ left: page * pages[0].clientWidth, behavior: smooth ? "smooth" : "auto" })
      mark(page)
    }
    // A hidden page box scrolls back to the start; that is not a page turn.
    pages.on("scroll", function() {
      if (pages[0].clientWidth && !restoring)
        mark(current())
    })
    dots.on("click", function() { show(Number(this.dataset.page), true) })
    // A mouse has no swipe, so dragging the page sideways turns it, as a
    // finger would. A drag does not count as a click on the tile under it.
    var drag = null, dragged = false
    pages.on("pointerdown", function(event) {
      dragged = false
      if (event.pointerType === "mouse" && event.button === 0)
        drag = { x: event.clientX, left: pages[0].scrollLeft }
    })
    pages[0].addEventListener("click", function(event) {
      if (dragged) {
        event.stopPropagation()
        event.preventDefault()
        dragged = false
      }
    }, true)
    // One home screen is open at a time, so the window listeners replace
    // those of the last one.
    $(window).off(".wighome").on("pointermove.wighome", function(event) {
      if (!drag) return
      var dx = event.clientX - drag.x
      if (Math.abs(dx) > 6 || dragged) {
        dragged = true
        pages.addClass("wig-home-dragging")
        pages[0].scrollLeft = drag.left - dx
      }
    }).on("pointerup.wighome pointercancel.wighome", function(event) {
      if (!drag) return
      var dx = event.clientX - drag.x, from = Math.round(drag.left / (pages[0].clientWidth || 1))
      drag = null
      pages.removeClass("wig-home-dragging")
      if (dragged)
        show(Math.abs(dx) > 40 ? Math.max(0, Math.min(1, from + (dx < 0 ? 1 : -1))) : from, true)
    })
    // Back on the home screen, or after the window is resized, the page
    // that was in view comes back.
    function restore() {
      if (pages[0].clientWidth && !drag) {
        restoring = true
        show(_homePage, false)
        requestAnimationFrame(function() { restoring = false })
      }
    }
    if (window.ResizeObserver)
      new ResizeObserver(restore).observe(pages[0])
    return restore
  }

  function MainScreen(name) {
    var gobj = {
      object: $(_.template(mTPL.main_0)({ id : "id-mainscreen", name: name || "" })),
      level : mSCR.LEVEL_1ST,
      update: function() {
        updateCategoryBar()
        $("#id-mainscreen-items").empty()
        var list = $("#id-mainscreen-list").empty()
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

          // The second page of the Phone skin's home screen: the same
          // category as a row of the list it had before.
          var row = $("<button type='button' class='wig-home-row'>").attr({ "data-category": i, "data-count": data.items.length })
          var text = $("<span class='wig-home-row-text'>").append($("<span class='wig-home-row-name'>").text(data.name))
          var names = data.items.length ? data.items.slice(0, 4) : [data.if0name]
          names.forEach(function(name) { text.append($("<span class='wig-home-row-item'>").text(name)) })
          row.append(text, $("<span class='wig-home-row-count'>").text(data.items.length))
          row.on("click", { button: "#"+data.id }, function(event) {
            $(event.data.button).trigger("click")
          })
          list.append(row)
        }
        if (!gobj.onvisible)
          gobj.onvisible = homeScreen(gobj.object)
      },
    }

    mSCR.Show(gobj)
  }

  function needrouting(screenidx) {
    return (screenidx == LOCATIONSCREEN)
  }

  //
  // @private
  // Generic function used to display the locations, you see, inventory or
  // tasks screens
  // @param   screenidx
  //
  function ListScreen(screenidx) {
    var gobj = {
      object: $(_.template(mTPL.list_0)({ id: "id-listscreen", category: screenidx, title: _screens[screenidx].name })),
      level : mSCR.LEVEL_2ND,
      update: function() {
        var items = _screens[screenidx].items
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
              needrouting : needrouting(screenidx)  ,
              distance    : item.distance           ,
              bearing     : item.bearing
            }
            $("#id-listscreen-items").append(_.template(mTPL.list_i)(data))
            mTPL.seticon(data)
            if (screenidx === INVENTORYSCREEN && !item.icon && item.commands.some(fieldView.isCheck)) {
              const row = document.getElementById(data.id)
              const tool = fieldView.instrument(item)
              if (tool) fieldView.icon(row, tool.src, tool)
              else if (item.media) mWIG.getImage(item.media, (src, field) => fieldView.icon(row, src, field))
            }
            mTPL.setrouting(data, mTPL.routxs)
            $("#"+data.id).on("click", { objidx: item.idx, clickable: item.clickable }, function(event) {
              if (event.data.clickable) engine.perform("click", String(event.data.objidx))
              DetailScreen(screenidx, event.data.objidx, false, false)
            })
          }
        } else {
          if (window.webwigoSheetLayout())
            $("#id-listscreen-items").text(_screens[screenidx].if0name)
          else mSCR.Hide(gobj)
        }
      },
      onshow: function() {
        $("#id-listscreen-back").click(function() {
          mSCR.Hide(gobj)
        })
      }
    }

    mSCR.Show(gobj)
  }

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
    function _back(gobj, screenidx, cmdwith) {
      mSCR.Hide(gobj)
      if (!cmdwith && screenidx !== DETAILSCREEN) {
        var scr = _screens[screenidx]
        if (scr.items.length > 0)
          ListScreen(screenidx)
      }
    }
    var item = __itembyobjidx(_screens[screenidx].items, objidx)
    var data = {
      id          : "id-detailscreen"     ,
      category    : screenidx,
      icon        : categoryIcons[screenidx] || categoryIcons[ITEMSCREEN],
      media       : undefined             ,
      name        : undefined             ,
      desc        : undefined             ,
      needrouting : needrouting(screenidx),
      distance    : undefined             ,
      bearing     : undefined
    }
    if (item != undefined)
      data.media = item.media

    var gobj = {
      object: $(_.template(mTPL.dtl__0)(data)),
      level : mSCR.LEVEL_3RD,
      prepare: function() { return mTPL.preload(data.media) },
      update: function() {
        var item = __itembyobjidx(_screens[screenidx].items, objidx)
        if (item != undefined) {
          data.media    = item.media
          data.name     = item.name
          data.desc     = item.description
          data.distance = item.distance
          data.bearing  = item.bearing

          $("#"+data.id+"-name").text(data.name)
          $("#"+data.id+"-task-state").text(item.complete ? "Complete" : "Incomplete")
          $("#"+data.id+"-desc").html(mTPL.richText(data.desc))
          // Nothing to show or read: the category's icon fills the screen instead.
          $("#"+data.id+"-empty").prop("hidden", !!(data.media || $.trim(data.desc || "")))
          mTPL.setrouting(data, mTPL.routxl)

          if (cmdwith) {
            DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, gobj)
          } else {
            DetailScreen_updateCommands(screenidx, objidx, gobj)
          }
          const inventory = screenidx === INVENTORYSCREEN && !cmdwith
          if (inventory && !data.media) {
            fieldView.detail(document.getElementById(data.id), item)
          } else {
            mTPL.setimage(data, inventory &&
              ((img, field) => fieldView.detail(img.closest("#id-detailscreen"), item, img.src, field)))
          }
          if (screenidx === INVENTORYSCREEN && !cmdwith)
            fleet.render(document.getElementById(data.id), item)
        } else {
          console.log("DetailScreen.update = item is undefined -> back")
          _back(gobj, screenidx, cmdwith)
        }
      },
      onshow: function() {
        $("#id-detailscreen-ok").click(function() {
          _back(gobj, screenidx, cmdwith)
        })
      }
    }

    var commands = gobj.object.find("#id-detailscreen-items")[0]
    handleCommandTaps(commands)
    watchCommandScroll(commands)
    mSCR.Show(gobj)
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
    $("#id-detailscreen-with").prop("hidden", true)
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
          if (fieldView.isCheck(cmd))
            $("#"+data.id).attr("data-check-position", "")
          $("#"+data.id).on("click", { objidx: objidx, cmdidx: cmd.idx }, function(event) {
            ExecuteCommand(obj, event.data.objidx, event.data.cmdidx, false)
          })
        }
      }
    }
  }

  function DetailScreen_updateWithCmds(screenidx, objidx, cmdidx, obj) {
    $("#id-detailscreen-items").empty()
    var cmd = __itembyobjidx(_screens[screenidx].items, objidx).commands.find(c => c.idx === cmdidx)
    if (!cmd) return
    // Say what the list of targets is for: "Use the tool on", "Give to".
    var lead = $.trim(cmd.text || "")
    if (lead && !/\b(on|to|with|at|in|for|from|into|onto)$/i.test(lead))
      lead += " on"
    $("#id-detailscreen-with").text(lead).prop("hidden", !lead)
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
      return engine.perform("invoke", JSON.stringify([objidx, cmdidx, tgtidx === false ? -1 : tgtidx]))
    })
  }

  _this.Reset = function() {
    progress.update([])
    for(var i = LOCATIONSCREEN ; i <= DETAILSCREEN ; i++)
      _screens[i].items = []
    mSCR.Clear()
    $("#id-emul-status").empty().prop("hidden", true)
    $("#id-emul-completion").prop("hidden", true)
  }

  _this.ShowCompletion = function() {
    $("#id-emul-completion").prop("hidden", false)
  }

  _this.Create = function(emudiv) {
    mSCR.Create(emudiv)
    progress.create()
    $(emudiv).append('<p id="id-emul-completion" role="status" hidden>Cartridge completed in the emulator.</p>')
    $(emudiv).append('<p id="id-emul-status" class="wig-text" role="status" hidden></p>')

    _this.listenTo(mWIG, "evt-wig-refresh-objects", function(obj) {
      _screens[LOCATIONSCREEN ].items = obj.zones
      _screens[ITEMSCREEN     ].items = obj.items
      _screens[INVENTORYSCREEN].items = obj.inven
      _screens[TASKSCREEN     ].items = obj.tasks
      progress.update(obj.inven)

      mSCR.Update()
    })

    _this.listenTo(mWIG, "evt-wig-getinput", GetInput)
    _this.listenTo(mWIG, "evt-wig-messagebox", MessageBox)

    _this.listenTo(mWIG, "evt-wig-status-text", function(text) {
      $("#id-emul-status").html(mTPL.richText(text)).prop("hidden", !text)
    })

    _this.listenTo(mWIG, "evt-wig-showscreen", ShowScreen)
  }

  // extends module with Backbone Events
  _.extend(_this, Backbone.Events)
  return _this
});
