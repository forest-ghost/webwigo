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
], function() {

  var _this     = {}

  // graphical objects (gobj) stack
  var _stack    = []

  // graphical operations queue
  var _queue    = []

  // cached jQuery object
  var _scrdiv   = null

  // levels
  _this.LEVEL_ERR = 0 // error screen
  _this.LEVEL_INI = 1 // splashscreen
  _this.LEVEL_TOP = 2 // popups (= messagebox, inputbox)
  _this.LEVEL_3RD = 3 // detailscreen
  _this.LEVEL_2ND = 4 // listscreen
  _this.LEVEL_1ST = 5 // mainscreen

  var NLEVELS = (_this.LEVEL_1ST+1)

  function get(i) {
    return _stack[i]
  }

  function set(i, gobj) {
    _stack[i] = gobj
  }

  function hide(obj) {
    gobj(obj).prop("hidden", true)
  }

  function show(obj) {
    gobj(obj).prop("hidden", false)
  }

  function gobj(obj) {
    return obj.object
  }

  function level(obj) {
    return obj.level
  }

  // One action can remove a detail, switch lists and open a question.
  // Keep the old screen until the new pictures are ready, then change the
  // stack in order and present only its final top. Never wait for a tap.
  // The next card is already laid out at full height when a phone's keyboard
  // starts to close. Hold the outgoing question until the bottom actions fit.
  // A hardware keyboard or an ordinary button-to-button change needs no wait.
  function dismissKeyboard(jobs, batch) {
    var viewport = window.visualViewport
    var root = document.documentElement
    var current = get(_this.LEVEL_TOP)
    if (!viewport || !root.hasAttribute("data-answer-keyboard") || !current) return
    var field = gobj(current)[0].querySelector("#id-getinput-value")
    if (!field || !jobs.some(function(job) {
      if (job.f === qhide) return job.p === current || job.p === _this.LEVEL_TOP
      return job.f === qshow && (typeof job.p === "number" ? job.p : level(job.p)) <= _this.LEVEL_TOP
    })) return
    if (document.activeElement === field) field.blur()
    function covered() {
      return Math.abs(viewport.scale - 1) < 0.01 && (viewport.offsetTop > 1 ||
        viewport.height + 1 < Math.max(root.clientHeight, window.innerHeight))
    }
    if (!covered()) return
    return new Promise(function(resolve) {
      function finish() {
        clearTimeout(timer)
        viewport.removeEventListener("resize", check)
        viewport.removeEventListener("scroll", check)
        batch.cancelKeyboard = null
        resolve()
      }
      // A slow dismissal can outlast a picture request. Give the viewport
      // time to settle after each change, with a limit for missing events.
      var timer
      var deadline = performance.now() + 2 * PREPARE_LIMIT
      function check() {
        var remaining = deadline - performance.now()
        if (!covered() || remaining <= 0) return finish()
        clearTimeout(timer)
        timer = setTimeout(finish, Math.min(PREPARE_LIMIT, remaining))
      }
      batch.cancelKeyboard = finish
      viewport.addEventListener("resize", check)
      viewport.addEventListener("scroll", check)
      check()
    })
  }

  var PREPARE_LIMIT = 1000
  var pending = null
  function schedule() {
    if (pending || !_queue.length) return
    var batch = pending = {}
    batch.timer = setTimeout(function() {
      if (pending !== batch) return
      var jobs = _queue.splice(0)
      function commit() {
        if (pending !== batch) return
        clearTimeout(batch.timer)
        var changed = false
        var focused = document.activeElement
        var ownedFocus = $(_scrdiv)[0]?.contains(focused)
        try {
          jobs.forEach(function(job) {
            if (pending !== batch) return
            if (job.f(job.p)) changed = true
            if (job.after) job.after()
          })
          if (!changed || pending !== batch) return
          refresh()
          if (ownedFocus && !focused.isConnected && document.activeElement === document.body)
            $(_scrdiv).find("button:visible:enabled").first().trigger("focus")
        } finally {
          if (pending === batch) pending = null
          schedule()
        }
      }
      var pictures = jobs.filter(function(job) {
        return job.f === qshow && job.p && job.p.prepare
      }).map(function(job) {
        return Promise.resolve().then(job.p.prepare)
      })
      var keyboard = dismissKeyboard(jobs, batch)
      if (!pictures.length && !keyboard) return commit()
      var images = new Promise(function(resolve) {
        batch.timer = setTimeout(resolve, PREPARE_LIMIT)
        Promise.allSettled(pictures).then(resolve)
      })
      Promise.all([images, keyboard]).then(commit)
    }, 0)
  }

  function queue(job) {
    _queue.push(job)
    schedule()
  }

  // How the screen that has just come into view arrived, for css/polish.css
  // to animate: "rise" for the poster, "forward" one
  // step deeper (menu, list, detail), "back" the other way, and "fade" for
  // whatever a closing message uncovers or a list that replaces another. A
  // screen redrawn in place right after it arrived keeps the same entrance.
  var _shownLevel = null
  var _entered = { level: null, kind: null, at: 0 }
  function enter(obj, from) {
    var lvl = level(obj)
    var kind = null
    // Fade messages and questions in place, including consecutive prompts.
    if (lvl === _this.LEVEL_TOP)
      kind = "fade"
    else if (lvl < _this.LEVEL_TOP)
      kind = "rise"
    else if (from === lvl)
      // Redrawn just after arriving, or one list swapped for another.
      kind = _entered.level === lvl && Date.now() - _entered.at < 120 ? _entered.kind : "fade"
    else if (from === null || from <= _this.LEVEL_TOP)
      kind = "fade"
    else
      kind = lvl < from ? "forward" : "back"
    if (!kind)
      return
    if (from !== lvl)
      _entered = { level: lvl, kind: kind, at: Date.now() }
    var el = gobj(obj)[0]
    el.setAttribute("data-enter", kind)
    // Taken off again, or the entrance would replay whenever the screen is
    // hidden and shown.
    setTimeout(function() { el.removeAttribute("data-enter") }, 450)
  }

  function refresh() {
    var fl_show = false
    var revealed
    var top = null
    for(var i = 0 ; i < NLEVELS ; i++) {
      var obj = get(i)
      if (obj != null) {
        // 0:popup -> 1:detailscreen -> 2:list screen -> 3:mainscreen (always if fl_show=false)
        if (!fl_show) {
          fl_show = true
          if (obj.update != null)
            obj.update()
          if (gobj(obj).prop("hidden"))
            revealed = obj
          top = i
          show(obj)
        } else {
          hide(obj)
        }
      }
    }
    if (revealed)
      enter(revealed, _shownLevel)
    _shownLevel = top
    if (revealed && revealed.onvisible && gobj(revealed).is(":visible"))
      revealed.onvisible()
  }

  function qshow(obj) {
    if (typeof obj == "number")
      obj = get(obj)
    if (obj) {
      var lvl = level(obj)
      var old = get(lvl)
      if (old != null)
        gobj(old).remove()
      set(lvl, obj)
      hide(obj)
      $(_scrdiv).append(gobj(obj))
      if (obj.onshow != null)
        obj.onshow()
      return true
    }
  }

  function qhide(obj) {
    if (typeof obj == "number")
      obj = get(obj)
    if (obj && get(level(obj)) === obj) {
      gobj(obj).remove()
      set(level(obj), null)
      return true
    }
  }

  _this.Create = function(scrdiv) {
    _scrdiv = scrdiv
  }

  _this.Show = function(obj) {
    queue({ f: qshow, p: obj })
  }

  // Let a host release its backdrop in the same paint as the replacement.
  _this.Hide = function(obj, after) {
    queue({ f: qhide, p: obj, after: after })
  }

  _this.Update = function() {
    for(var i = 0 ; i < NLEVELS ; i++) {
      var obj = get(i)
      if (obj != null && obj.update != null)
        obj.update()
    }
  }

  _this.Clear = function(level) {
    // A navigation clear belongs with its following Show. A full reset
    // (Stop or a different cartridge) cancels even an in-flight preload.
    if (level != null) return _this.Hide(level)
    _queue.length = 0
    if (pending) clearTimeout(pending.timer)
    if (pending?.cancelKeyboard) pending.cancelKeyboard()
    pending = null
    for(var i = 0 ; i < NLEVELS ; i++) qhide(i)
    _shownLevel = null
    _entered = { level: null, kind: null, at: 0 }
  }

  return _this
});
