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

define(["lib/m_rdr", "app/app0"], function(reader, app) {
  // Code and Files are separate fullPage sections. Clear the previous
  // cartridge immediately, then build the requested section on first visit.
  return function setupSection(name, index, available, render) {
    const panel = $("#id-" + name)
    const button = $("#id-tab-btn-" + name)
    let cartridge
    let rendered = false

    button.on("click", () => $.fn.fullpage.moveTo(index))
    reader.on("evt-gwx-loaded", function(gwx) {
      panel.empty()
      cartridge = available(gwx) ? gwx : null
      rendered = false
      button.toggleClass("disabled", !cartridge).prop("disabled", !cartridge)
    })
    app.on("evt-app-on-section-loaded", function(anchor, current) {
      if (current !== index) return
      if (!cartridge) {
        $.fn.fullpage.silentMoveTo(SECTION_HOME)
        return
      }
      if (!rendered) {
        rendered = true
        render(panel, cartridge)
      }
    })
  }
})
