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
], function(mWIG, luamsg, splash, routxl, routxs, main_0, main_i, msgbox, inpbox, list_0, list_i, dtl__0, dtl__i) {

  // Compile on first use. A list and subsequent updates reuse the same renderer.
  function template(source) {
    let render
    return function(data) {
      if (!render) render = _.template(source)
      return render(data)
    }
  }

  const _this = {
    luamsg: template(luamsg),
    splash: template(splash),
    routxl: template(routxl),
    routxs: template(routxs),
    main_0: template(main_0),
    main_i: template(main_i),
    msgbox: template(msgbox),
    inpbox: template(inpbox),
    list_0: template(list_0),
    list_i: template(list_i),
    dtl__0: template(dtl__0),
    dtl__i: template(dtl__i)
  }

  _this.richText = function(value) {
    return DOMPurify.sanitize(value == null ? "" : String(value), {
      ALLOWED_TAGS: ["a", "b", "br", "em", "i", "li", "ol", "p", "span", "strong", "u", "ul"],
      ALLOWED_ATTR: ["href", "title"],
      ALLOW_DATA_ATTR: false,
      ALLOW_ARIA_ATTR: false
    })
  }

  const pictures = window.WherigoPlayerUI.pictures(() => mWIG)
  _this.setimage = pictures.setimage
  _this.seticon = pictures.seticon
  _this.preload = pictures.preload
  _this.resetPictures = pictures.reset
  mWIG.on("evt-wig-reset", pictures.reset)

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

  function formatDistance(metres) {
    if (_this.units() === "imperial") {
      if (metres < 1) return "0ft"
      const feet = metres * 3.28084
      if (feet < 1000) return Math.floor(feet) + "ft"
      const miles = metres / 1609.344
      if (miles < 100) return (Math.floor(miles * 10) / 10).toFixed(1) + "mi"
      return Math.floor(miles) + "mi"
    }
    if (metres < 1000) return Math.floor(metres) + "m"
    if (metres < 100000) return (Math.floor(metres) / 1000).toFixed(1) + "km"
    return Math.floor(metres / 1000) + "km"
  }

  const directions = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"]
  _this.setrouting = function(data, render) {
    if (!data.needrouting) return
    const degrees = ((Math.round(Number(data.bearing)) % 360) + 360) % 360
    const here = Math.floor(data.distance) === 0
    $("#" + data.id + "-routing").html(render({
      distance: formatDistance(data.distance),
      here,
      bearing: here ? "visibility: hidden" : "transform: rotate(" + Number(data.bearing) + "deg)",
      degrees,
      direction: directions[Math.round(degrees / 45) % 8] || ""
    }))
  }

  return _this
});
