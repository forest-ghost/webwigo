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

define(["require", "text!app/tpl/code.html", "app/section"], function(require, source, setupSection) {
  return function setupCode() {
    setupSection("code", SECTION_CODE, gwx => gwx.canSeeCode(), function(panel, gwx) {
      const template = _.template(source)
      // Line numbers stand in their own column, so they stay put while a
      // long line is scrolled sideways.
      var code = String(gwx.getCode() || "").replace(/^\n+|\s+$/g, "")
      var lines = code.split("\n").length
      var numbers = []
      for (var n = 1; n <= lines; n++)
        numbers.push(n)
      panel.html(template({
        code: code,
        lines: lines,
        numbers: numbers.join("\n")
      }))
      if (!document.getElementById("id-prism-style"))
        $("<link>", { id: "id-prism-style", rel: "stylesheet", href: window.webwigoAsset("lib/prism.css") }).appendTo("head")
      require(["prism"], function(Prism) {
        var source = document.querySelector("#id-code code")
        if (source)
          Prism.highlightElement(source)
      })
      // force a rebuild to get the scrollbar
      $.fn.fullpage.reBuild();
    })
  }
})
