/*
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

// Settings > Emulator look. The looks themselves are in css/looks.css.
define([], function() {

  var LOOKS = [["default", "Default"], ["phone", "Phone"], ["gps", "GPS"], ["atlas", "Atlas"]]
  var KEY = "webwigo-emulator-look"

  return function setupEmulatorLook() {
    var button = $("#id-emulator-look")
    var index = 0
    try {
      var saved = localStorage.getItem(KEY)
      LOOKS.forEach(function(look, i) { if (look[0] === saved) index = i })
    } catch (error) {}

    function apply() {
      document.documentElement.setAttribute("data-emulator-look", LOOKS[index][0])
      button.find(".toggle-state").text(LOOKS[index][1])
      button.attr("aria-label", "Emulator look: " + LOOKS[index][1] + ". Activate to change.")
    }

    button.on("click", function(event) {
      // Keep the Settings menu open so the looks can be compared.
      event.stopPropagation()
      index = (index + 1) % LOOKS.length
      try { localStorage.setItem(KEY, LOOKS[index][0]) } catch (error) {}
      apply()
    })
    apply()
  }
})
