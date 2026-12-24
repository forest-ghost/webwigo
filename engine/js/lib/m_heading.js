// Optional orientation of a compass illustration. The cartridge supplies
// the reading. This module never receives player or target coordinates.
define([], function() {
  let current

  function heading(event) {
    // Ordinary relative alpha starts at an arbitrary direction. It cannot
    // establish north. Safari supplies a separate clockwise compass value.
    const screenAngle = window.screen.orientation?.angle ?? window.orientation ?? 0
    const { webkitCompassHeading: compass, webkitCompassAccuracy: accuracy, alpha } = event
    if (Number.isFinite(compass) && compass >= 0 && compass <= 360) {
      if (Number.isFinite(accuracy) && (accuracy < 0 || accuracy > 45)) return
      return compass + screenAngle
    }
    if ((event.absolute || event.type === "deviceorientationabsolute") &&
        Number.isFinite(alpha) && alpha >= 0 && alpha <= 360)
      return 360 - alpha + screenAngle
  }

  function attach(dial) {
    const sensor = window.DeviceOrientationEvent
    if (!window.isSecureContext || !sensor || !navigator.maxTouchPoints) return
    const detail = dial.closest("#id-detailscreen")
    if (!detail || detail.hidden || current?.dial === dial) return
    current?.remove()
    const control = document.createElement("button")
    control.type = "button"
    control.className = "wig-heading-toggle"
    const idle = "Use phone compass"
    const fallback = "North up · Retry"
    let listening = false, turn = 0, timer, generation = 0
    function state(text, pressed) {
      if (control.textContent !== text) control.textContent = text
      control.setAttribute("aria-pressed", String(pressed))
    }
    function orient(event) {
      const value = heading(event)
      if (!Number.isFinite(value)) return
      clearTimeout(timer)
      // Rotate the dial and arrow together by the shortest arc. Leave the
      // on-screen bearing in the cartridge's original precision.
      const delta = ((-value - turn) % 360 + 540) % 360 - 180
      if (Math.abs(delta) >= 0.5) {
        turn += delta
        dial.style.setProperty("--phone-turn", turn + "deg")
      }
      if (control.textContent !== "Phone compass on") state("Phone compass on", true)
    }
    function stop(text = idle) {
      generation++
      clearTimeout(timer)
      window.removeEventListener("deviceorientationabsolute", orient)
      window.removeEventListener("deviceorientation", orient)
      listening = false
      turn = 0
      dial.style.removeProperty("--phone-turn")
      state(text, false)
    }
    async function listen(permissionRequest) {
      if (listening) { window.skins.stopCompass(); return stop() }
      const request = ++generation
      listening = true
      state("Hold phone flat…", true)
      try {
        const permission = permissionRequest ? await permissionRequest : sensor.requestPermission ? await sensor.requestPermission(true) : "granted"
        if (request !== generation) return
        if (permission !== "granted") return stop(fallback)
        window.addEventListener("deviceorientationabsolute", orient)
        window.addEventListener("deviceorientation", orient)
        timer = setTimeout(() => stop(fallback), 4000)
      } catch {
        if (request === generation) stop(fallback)
      }
    }
    function remove() {
      watch.disconnect()
      window.removeEventListener("pagehide", remove)
      document.removeEventListener("visibilitychange", visibility)
      stop()
      control.remove()
      dial.classList.remove("wig-compass-dial")
      current = null
    }
    function visibility() {
      if (document.hidden) stop()
    }
    const watch = new MutationObserver(() => {
      if (!dial.isConnected || detail.hidden || !control.isConnected) remove()
    })
    current = { dial, remove }
    state(idle, false)
    dial.classList.add("wig-compass-dial")
    detail.querySelector("#id-detailscreen-desc").after(control)
    watch.observe(document.getElementById("id-emul"), { subtree: true, childList: true, attributeFilter: ["hidden"] })
    document.addEventListener("visibilitychange", visibility)
    window.addEventListener("pagehide", remove)
    control.onclick = () => listen()
    const initial = window.skins.compassPermission()
    if (initial) listen(initial)
  }
  return { attach }
})
