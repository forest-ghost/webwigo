// Mirror reports the player can already read in Inventory. Never scan game
// variables or run a second clock. Movement timers aren't time limits.
define(["app/prefs"], function(prefs) {
  function parse(item) {
    if (!item || item.class !== "ZItem" || typeof item.description !== "string" || item.description.length > 700) return
    const text = item.description.trim()
    if (item.name === "Game progress" || item.name === "Lantern") {
      const parts = text.replace(/\. The final zone is now in Locations\.$/, "").split(" · ")
      if (/^(?:Eggs collected|Targets reached|Lights out): \d+ \/ \d+$/.test(parts[0])) parts.shift()
      const report = {}
      for (const part of parts) {
        const match = /^(Score|Seconds left): (\d{1,16})$/.exec(part)
        if (!match || !Number.isSafeInteger(Number(match[2]))) return
        const key = match[1] === "Score" ? "score" : "timer"
        if (report[key] !== undefined) return
        report[key] = Number(match[2])
      }
      if (report.score !== undefined || report.timer !== undefined) return report
    }
    // A timed round can include a target, personal best and remaining targets.
    if (Array.isArray(item.commands) && item.commands.some(c => c && c.text === "Check score" && c.enabled)) {
      const lines = text.split(/\r?\n|<br\s*\/?>/i)
      const paused = lines[0] === "Paused"
      if (paused) lines.shift()
      const round = /^(\d{1,6}) \/ (\d{1,6}) points \| (\d{1,6})s left$/.exec(lines[0])
      if (round && /^Best: \d+$/.test(lines[1]) && Number(round[2]) > 0) {
        return { score:Number(round[1]), timer:Number(round[3]), paused }
      }
    }
  }

  function clock(seconds) {
    const pair = n => String(n).padStart(2, "0")
    const minutes = Math.floor(seconds / 60)
    return (minutes >= 60 ? Math.floor(minutes / 60) + ":" + pair(minutes % 60) : minutes) + ":" + pair(seconds % 60)
  }
  let bar
  const fields = []
  // The simulator position switch and host toolbar have different heights
  // in sheet mode, landscape and embedded players. Follow their actual edge.
  function place() {
    if (bar.hidden) return
    const frame = bar.parentElement.getBoundingClientRect()
    const gps = document.getElementById("id-tab-gpsr-toaster").getBoundingClientRect()
    const toolbar = document.getElementById("header").getBoundingClientRect()
    const edge = gps.height && gps.left < frame.left + frame.width / 2 ? gps.bottom : toolbar.bottom
    bar.style.top = Math.max(10, Math.ceil(edge - frame.top) + 8) + "px"
  }
  function display() {
    const wasHidden = bar.hidden
    for (const field of fields) {
      const hide = field.toggle.parentElement.hidden || field.toggle.getAttribute("aria-pressed") !== "true"
      if (field.label.hidden !== hide) field.label.hidden = hide
    }
    const empty = fields.every(field => field.label.hidden)
    if (wasHidden !== empty) bar.hidden = empty
    if (wasHidden && !bar.hidden) place()
  }
  function create() {
    if (bar) return
    bar = document.getElementById("map-progress")
    const layout = new ResizeObserver(place)
    for (const el of [bar.parentElement, document.getElementById("header"), document.getElementById("id-tab-gpsr-toaster")])
      layout.observe(el)
    for (const key of ["score", "timer"]) {
      const toggle = document.getElementById("id-map-" + key + "-toggle")
      const label = document.getElementById("map-" + key)
      const pref = "webwigo-show-" + key
      toggle.setAttribute("aria-pressed", prefs.get(pref,"on") !== "off")
      toggle.addEventListener("click", event => {
        event.stopPropagation()
        const enabled = toggle.getAttribute("aria-pressed") !== "true"
        toggle.setAttribute("aria-pressed",enabled)
        prefs.set(pref,enabled ? "on" : "off")
        display()
      })
      fields.push({ key, toggle, label, value:label.querySelector("b") })
    }
  }
  function update(items) {
    if (!bar) return
    let report
    for (const item of items || []) {
      report = parse(item)
      if (report) break
    }
    for (const {key,toggle,label,value} of fields) {
      const n = report && report[key]
      if (toggle.parentElement.hidden !== (n === undefined)) toggle.parentElement.hidden = n === undefined
      const text = n === undefined ? "" : key === "timer" ? clock(n) : String(n)
      if (value.textContent !== text) value.textContent = text
      if (key === "timer") {
        const paused = Boolean(report && report.paused)
        label.classList.toggle("countdown-low", n <= 10 && !paused)
        if (label.querySelector("i").classList.contains("fa-pause") !== paused) {
          label.querySelector("i").className = paused ? "fa fa-pause" : "fa fa-clock-o"
          label.querySelector(".sr-only").textContent = paused ? "Paused, time left " : "Time left "
        }
      }
    }
    display()
  }
  return { create, update }
})
