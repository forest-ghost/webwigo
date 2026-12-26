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
  "string",
  "lib/m_wig",
  "text!lib/tpl/luamsg.html",
  "text!lib/tpl/splash.html",
  "text!lib/tpl/routxl.html",
  "text!lib/tpl/routxs.html",
  "text!lib/tpl/main_0.html",
  "text!lib/tpl/main_i.html",
  "text!lib/tpl/msgbox.html",
  "text!lib/tpl/inpbox.html",
  "text!lib/tpl/list_0.html",
  "text!lib/tpl/list_i.html",
  "text!lib/tpl/dtl__0.html",
  "text!lib/tpl/dtl__i.html"
], function(string, mWIG, luamsg, splash, routxl, routxs, main_0, main_i, msgbox, inpbox, list_0, list_i, dtl__0, dtl__i) {

  var _this = {}

  _this.richText = function(value) {
    return DOMPurify.sanitize(value == null ? "" : String(value), {
      ALLOWED_TAGS: ["a", "b", "br", "em", "i", "li", "ol", "p", "span", "strong", "u", "ul"],
      ALLOWED_ATTR: ["href", "title"],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false
    })
  }

  // templates
  _this.luamsg = luamsg
  _this.splash = splash
  _this.routxl = routxl
  _this.routxs = routxs
  _this.main_0 = main_0
  _this.main_i = main_i
  _this.msgbox = msgbox
  _this.inpbox = inpbox
  _this.list_0 = list_0
  _this.list_i = list_i
  _this.dtl__0 = dtl__0
  _this.dtl__i = dtl__i

  function __setmedia(id, media, present) {
    var target = $(id)
    // An archived resource can finish loading after the item has changed.
    target.data("media", media ?? null)
    if (!media) {
      target.removeAttr("src")
      if (target[0] && present) present(target[0])
      return
    }
    target.attr({ alt: "", title: "" })
    mWIG.getImage(media, function(src, field, name) {
      if (target.data("media") !== media) return
      target.attr({ alt: name || "", title: name || "", src: src })
      if (present && target[0]?.isConnected)
        present(target[0], field)
    })
  }

  // Loads and decodes a picture before its screen is shown, so the text
  // does not appear first and then jump down when the picture arrives.
  // The decoded image is kept so the screen's own <img> finds it ready.
  var _ready = {}
  mWIG.on("evt-wig-reset", function() { _ready = {} })
  _this.preload = function(media) {
    return new Promise(function(resolve) {
      if (!media)
        return resolve()
      mWIG.getImage(media, function(src) {
        if (!src)
          return resolve()
        if (_ready[src])
          return _ready[src].then(resolve)
        var img = new Image()
        _ready[src] = new Promise(function(done) {
          img.onload = function() {
            (img.decode ? img.decode() : Promise.resolve()).catch(function() {}).then(function() { done(img) })
          }
          img.onerror = function() { delete _ready[src]; done() }
        })
        img.src = src
        _ready[src].then(resolve)
      })
    })
  }

  _this.setimage = function(data, present) {
    if (data.media || present)
      __setmedia("#"+data.id+"-img", data.media, present)
  }

  _this.seticon = function(data) {
    if (data.icon)
      __setmedia("#"+data.id+"-ico", data.icon)
  }

  // Distances show in metres and kilometres, or in feet and miles. A saved
  // choice wins; otherwise the browser's region picks (feet in the US).
  _this.UNITS_KEY = "webwigo-distance-units"
  _this.units = function() {
    var saved = null
    try { saved = localStorage.getItem(_this.UNITS_KEY) } catch (error) {}
    if (saved === "metric" || saved === "imperial")
      return saved
    var region = (navigator.language || "").split("-")[1] || ""
    return /^(US|LR|MM)$/i.test(region) ? "imperial" : "metric"
  }

  _this.setrouting = function(data, T) {
    var d = data.distance
    var b = data.bearing
    var deg = ((Math.round(Number(b)) % 360) + 360) % 360
    var dir = isNaN(deg) ? "" :
      ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"][Math.round(deg / 45) % 8]

    var here = Math.floor(d) == 0
    var imperial = _this.units() === "imperial"
    if (here) {
      d = imperial ? "0ft" : "0m"
      b = "visibility: hidden"
    } else {
      if (imperial) {
        var feet = d * 3.28084
        var miles = d / 1609.344
        if (feet < 1000)
          d = string.sprintf("%dft", Math.floor(feet))
        else if (miles < 100)
          d = string.sprintf("%3.1fmi", Math.floor(miles * 10) / 10)
        else
          d = string.sprintf("%4dmi", Math.floor(miles))
      } else if (d < 1000) {
        d = string.sprintf("%dm", Math.floor(d))
      } else {
        if (d < 100000) {
          d = string.sprintf("%3.1fkm", Math.floor(d)/1000)
        } else {
          d = string.sprintf("%4dkm", Math.floor(d)/1000)
        }
      }
      d = d.trim()
      b = [
        "transform        : rotate("+b+"deg)",
        "-moz-transform   : rotate("+b+"deg)",
        "-webkit-transform: rotate("+b+"deg)"
      ]
      b = b.join(";")
    }
    $("#"+data.id+"-routing").html(_.template(T)({ distance: d, here: here, bearing: b, degrees: deg, direction: dir }))
  }

  return _this
});
