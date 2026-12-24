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

define(["lib/m_gps", "lib/m_compass"], function(gps, compass) {
  // Play starts the watch. The status bar is available to retry during a game.
  return function initializeGpsStatus() {
    const status = document.getElementById("id-gps-status")
    gps.on("evt-gps-status", text => { status.textContent = text })
    // After "Not now" or a block, tapping the status bar tries again.
    status.parentNode.addEventListener("click", () => {
      if (gps.isOverride()) return
      compass.requestHeading()
      if (!gps.IsEnabled()) gps.Start()
    })
  }
})
