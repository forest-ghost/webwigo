// SPDX-License-Identifier: GPL-3.0-or-later
// Sandbox only. This module owns the GPS override button and simulated drags.
// Normal geolocation never installs these marker listeners.
define([], function() {
  return function bindGpsOverride(map, player, gps) {
    const button = $("#id-gps-override")
    if (!button.length) return

    // Adapted from Nicolas Bertin's WebWigo js/app/emap.js. Underscore
    // 1.8.2 has no throttle.cancel(), so ignore callbacks from a finished drag.
    let move
    function start() {
      const send = _.throttle(() => {
        if (move === send) gps.movePin(player.getLatLng().wrap())
      }, 500)
      move = send
      player.on("drag", move)
    }
    function cancel() {
      if (move) player.off("drag", move)
      move = null
    }
    function drop() {
      cancel()
      gps.movePin(player.getLatLng().wrap())
    }
    function update(enabled) {
      button.attr("aria-pressed", String(enabled))
      player.getElement().classList.toggle("gps-draggable", enabled)
      if (enabled) {
        player.on("dragstart", start).on("dragend", drop)
        player.dragging.enable()
      } else {
        player.off("dragstart", start).off("dragend", drop)
        cancel()
        player.dragging.disable()
      }
    }
    button.on("click", () => gps.setOverride(!gps.isOverride(), map.getCenter().wrap()))
    gps.on("evt-gps-override", update)
    update(gps.isOverride())
  }
})
