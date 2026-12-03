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

  // A screen with a picture waits for it (up to a second) before it is
  // shown, so its text does not flash higher up and then jump down. The
  // screen it replaces stays in view meanwhile, and later operations wait
  // their turn. Clear() drops a screen that is still waiting.
  var PREPARE_LIMIT = 1000
  var _generation = 0
  var _qexec_running = false
  function qexec() {
    if (_queue.length > 0) {
      _qexec_running = true
      _.delay(function() {
        var op = _queue.shift()
        if (!op)
          return qexec()
        var obj = op.f === qshow && typeof op.p !== "number" ? op.p : null
        if (!obj || !obj.prepare) {
          op.f(op.p)
          return qexec()
        }
        var generation = _generation
        var done = false
        function go() {
          if (done) return
          done = true
          if (generation === _generation)
            op.f(op.p)
          qexec()
        }
        setTimeout(go, PREPARE_LIMIT)
        Promise.resolve().then(obj.prepare).then(go, go)
      }, 0)
    } else {
      _qexec_running = false
    }
  }

  function queue(job) {
    _queue.push(job)
    if (! _qexec_running)
      qexec()
  }

  function refresh() {
    var fl_show = false
    var revealed
    for(var i = 0 ; i < NLEVELS ; i++) {
      var obj = get(i)
      if (obj != null) {
        // 0:popup -> 1:detailscreen -> 2:list screen -> 3:mainscreen (always if fl_show=false)
        if (! fl_show || (! fl_show && i == _this.LEVEL_1ST)) {
          fl_show = true
          if (obj.update != null)
            obj.update()
          if (gobj(obj).prop("hidden"))
            revealed = obj
          show(obj)
        } else {
          hide(obj)
        }
      }
    }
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
      refresh()
    }
  }

  function qhide(obj) {
    if (typeof obj == "number")
      obj = get(obj)
    if (obj && get(level(obj)) === obj) {
      var ownedFocus = gobj(obj)[0].contains(document.activeElement)
      gobj(obj).remove()
      set(level(obj), null)
      refresh()
      if (ownedFocus && document.activeElement === document.body)
        $(_scrdiv).find("button:visible:enabled").first().trigger("focus")
    }
  }

  _this.Create = function(scrdiv) {
    _scrdiv = scrdiv
  }

  _this.Show = function(obj) {
    queue({ f: qshow, p: obj })
  }

  _this.Hide = function(obj) {
    queue({ f: qhide, p: obj })
  }

  _this.Update = function() {
    for(var i = 0 ; i < NLEVELS ; i++) {
      var obj = get(i)
      if (obj != null && obj.update != null)
        obj.update()
    }
  }

  _this.Clear = function(level) {
    function clear(level) {
      var obj = get(level)
      if (obj != null) {
        gobj(obj).remove()
        set(level, null)
        return true
      }
      return false
    }
    var r = false
    if (level) {
      r = clear(level)
    } else {
      _queue.length = 0
      _generation++
      for(var i = 0 ; i < NLEVELS ; i++)
        r = r | clear(i)
    }
    if (r)
      refresh()
  }

  return _this
});
