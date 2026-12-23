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

// The start of a run is where the simulator actually placed the pin.
// A cartridge can choose a different point when Play follows the title screen.
define(["lib/m_map", "lib/m_tpl"], function(mMAP, mTPL) {
  function distanceLabel(metres) {
    if (mTPL.units() === "imperial") {
      if (metres >= 1609.344) return (metres / 1609.344).toFixed(1) + " mi"
      return Math.round(metres * 3.28084) + " ft"
    }
    return metres >= 1000 ? (metres / 1000).toFixed(1) + " km" : Math.round(metres) + " m"
  }

  return function setupStartPoint(L, map, player, visibleMapArea, centerInView) {
    var start, marker, timer
    var flag = L.control.custombutton({
      title: "Starting point", icon: "fa fa-flag", callback: toggle
    }).addTo(map)
    var link = flag.link
    var holder = link.parentNode
    holder.classList.add("start-control")
    holder.hidden = true
    link.id = "start-actions"
    link.setAttribute("aria-expanded", "false")
    link.setAttribute("aria-controls", "start-menu")

    // Use keydown for Enter as well as Space so keyboard focus always moves
    // into the menu, regardless of synthesized click details in the browser.
    link.addEventListener("keydown", function(event) {
      if (event.key !== "Enter") return
      event.preventDefault()
      event.stopPropagation()
      toggle(event)
    })

    var menu = document.createElement("section")
    menu.id = "start-menu"
    menu.hidden = true
    menu.setAttribute("aria-label", "Starting point")
    menu.innerHTML =
      '<header><strong>Starting point</strong><span class="start-distance"></span></header>' +
      '<button type="button" id="center-start">' +
        '<span class="symbol"><i class="fa fa-crosshairs" aria-hidden="true"></i></span>' +
        '<span>Center map on start<small>Leave the player where they are</small></span>' +
      '</button>' +
      '<button type="button" id="move-start">' +
        '<span class="symbol"><i class="fa fa-user" aria-hidden="true"></i></span>' +
        '<span>Move player to start<small>Continue without restarting</small></span>' +
      '</button>'
    document.body.appendChild(menu)
    var center = menu.querySelector("#center-start")
    var move = menu.querySelector("#move-start")
    var distance = menu.querySelector(".start-distance")
    var status = document.createElement("div")
    status.className = "start-status"
    status.setAttribute("role", "status")
    status.hidden = true
    document.body.appendChild(status)
    var reduced = matchMedia("(prefers-reduced-motion: reduce)")

    function place() {
      if (menu.hidden) return
      var b = link.getBoundingClientRect()
      if (!b.width) return close()
      var x = b.left > menu.offsetWidth + 22 ? b.left - menu.offsetWidth - 12 : b.right + 12
      var room = visibleMapArea()
      var low = Math.max(8, room.top + 8)
      var high = Math.max(low, room.bottom - menu.offsetHeight - 10)
      var y = innerWidth <= 700 ? b.bottom - menu.offsetHeight : b.top + (b.height - menu.offsetHeight) / 2
      menu.style.left = Math.max(8, Math.min(innerWidth - menu.offsetWidth - 8, x)) + "px"
      menu.style.top = Math.min(high, Math.max(low, y)) + "px"
    }

    function close(focus) {
      menu.hidden = true
      link.setAttribute("aria-expanded", "false")
      if (focus) link.focus({ preventScroll: true })
    }

    function update() {
      if (!start) return
      var metres = map.distance(player.getLatLng(), start)
      var near = metres < 0.5
      // Never place an interactive flag over the draggable player.
      marker.getElement().classList.toggle("at-start", near)
      if (menu.hidden) return
      distance.textContent = near ? "At start" : distanceLabel(metres) + " away"
      move.disabled = near
    }

    function toggle(event) {
      if (!start || holder.hidden) return
      if (!menu.hidden) return close()
      status.hidden = true
      menu.hidden = false
      link.setAttribute("aria-expanded", "true")
      update()
      place()
      var trigger = event.originalEvent || event
      if (trigger.detail === 0 || trigger.type === "keydown")
        center.focus({ preventScroll: true })
    }

    function select(movePlayer) {
      if (!start) return
      var room = centerInView(start, null, !reduced.matches)
      close(true)
      if (movePlayer)
        mMAP.setPlayerLocation({ lat: start.lat, lng: start.lng })
      status.style.left = (room.left + room.width / 2) + "px"
      status.style.top = (room.bottom - 54) + "px"
      status.textContent = movePlayer ? "Player moved to start" : "Map centered on start"
      status.hidden = false
      clearTimeout(timer)
      timer = setTimeout(function() { status.hidden = true }, 2100)
    }

    center.onclick = function() { select(false) }
    move.onclick = function() { select(true) }
    window.addEventListener("resize", place)
    var resize = new ResizeObserver(place)
    resize.observe(map.getContainer())
    resize.observe(holder.parentElement)
    new MutationObserver(place).observe(map.getContainer(), { attributes: true, attributeFilter: ["style"] })

    function dismissOutside(event) {
      if (menu.hidden || menu.contains(event.target) || holder.contains(event.target)) return
      if (marker && marker.getElement().contains(event.target)) return
      close()
    }
    document.addEventListener("pointerdown", dismissOutside, true)
    document.addEventListener("focusin", dismissOutside)
    document.addEventListener("keydown", function(event) {
      if (menu.hidden) return
      if (event.key === "Escape") {
        event.preventDefault()
        event.stopPropagation()
        close(true)
      } else if (menu.contains(event.target) && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
        event.preventDefault()
        event.stopPropagation()
        var target = event.target === center && !move.disabled ? move : center
        target.focus()
      } else if (event.key === "Tab") {
        var last = move.disabled ? center : move
        if (event.target === (event.shiftKey ? center : last)) close(true)
      }
    }, true)

    function reset() {
      close()
      clearTimeout(timer)
      holder.hidden = true
      status.hidden = true
      start = null
      if (marker) marker.remove()
      marker = null
    }

    player.on("move", update)
    mMAP.on("evt-map-reset", reset)
    mMAP.on("evt-map-start", function(loc) {
      reset()
      if (!Number.isFinite(loc.lat) || !Number.isFinite(loc.lng) ||
          Math.abs(loc.lat) > 85 || Math.abs(loc.lng) > 180) return
      start = L.latLng(loc.lat, loc.lng)
      holder.hidden = false
      marker = L.marker(start, {
        title: "Starting location", zIndexOffset: 450,
        icon: L.divIcon({
          className: "start-flag", iconSize: [34, 42], iconAnchor: [17, 41],
          html: '<span><i class="fa fa-flag" aria-hidden="true"></i></span><b>Start</b>'
        })
      }).addTo(map)
      marker.on("click", toggle)
      marker.getElement().setAttribute("aria-label", "Starting location")
      document.querySelectorAll("#id-debug-panel, #emulator-panel").forEach(function(panel) {
        resize.observe(panel)
      })
      update()
    })
  }
})
