// Optional field media presentation. See lib/field-media.LICENSE.
define(["lib/m_heading"], function(heading) {
  const directions = ["North", "Northeast", "East", "Southeast", "South", "Southwest", "West", "Northwest"]
  const meter = '<svg viewBox="0 0 192 192" aria-hidden="true">' +
    '<path fill="#043d3a" d="M59 67Q60 62 66 62H128Q135 62 136 67L138 79Q139 85 131 85H62Q54 85 56 79Z"/>' +
    '<text x="96" y="80" text-anchor="middle" fill="#ffefbb" font-family="Consolas,monospace" font-weight="bold"></text></svg>'
  const dial = '<svg viewBox="0 0 192 192" aria-hidden="true">' +
    '<path fill="#ffe7bf" d="M90 68Q94 66 99 68L103 139Q102 148 91 146Q82 141 87 125Z"/>' +
    '<g class="wig-needle"><path fill="#043637" stroke="#081e20" stroke-width="1.5" stroke-linejoin="round" d="M88 134L94 70L98 134Z"/>' +
    '<path fill="#38807b" d="M89 127L94 74L91 125Z"/></g>' +
    '<circle cx="93.4" cy="135" r="7" fill="#ff680d" stroke="#06272a" stroke-width="2"/>' +
    '<path d="M88 135Q89 129 95 130" stroke="#ffe798" fill="none"/></svg>'
  // The 192px thermometer poster carries the six labeled ticks. Only
  // animate a reading the cartridge provides, never infer it from GPS.
  const temperatures = ["Freezing", "Cold", "Cool", "Warm", "Hot", "Burning"]
  const colors = ["#285cb6", "#1679bd", "#008781", "#d38010", "#db510b", "#c62728"]
  const height = level => "scaleY(" + (level < 0 ? 0 : (20 + 22 * level) / 130) + ")"
  let temperatureCheck
  const thermometer = '<svg viewBox="0 0 192 192" aria-hidden="true">' +
    '<g class="wig-liquid" fill="#8299a4">' +
    '<rect class="wig-column" x="47" y="30" width="12" height="130" rx="6"/>' +
    '<circle cx="53" cy="160" r="12"/></g>' +
    '<path d="M46 159q1-5 6-6" stroke="#fff" opacity=".75" stroke-width="3" stroke-linecap="round" fill="none"/></svg>'
  const compass = '<svg viewBox="0 0 192 192" aria-hidden="true">' +
    '<g class="wig-needle" stroke-linejoin="round"><path d="M96 146L87 96H105Z" fill="#f4e6cb" stroke="#b3976a"/>' +
    '<path d="M96 46L87 96H105Z" fill="#ff7033" stroke="#ffaf56"/>' +
    '<path d="M96 46L105 96L96 146Z" fill="#722900" opacity=".26"/>' +
    '<circle cx="96" cy="96" r="7" fill="#11384d" stroke="#ffd078" stroke-width="3"/></g></svg>'

  function enabled() {
    return !document.documentElement.hasAttribute("data-host-field-media")
  }

  function message(img, field) {
    if (field?.type !== "link" || !enabled()) return
    const link = document.createElement("a")
    link.className = "wig-video-link"
    link.href = field.href
    link.textContent = field.label + " ↗"
    link.target = "_blank"
    link.rel = "noopener noreferrer"
    link.referrerPolicy = "no-referrer"
    img.after(link)
  }

  function isCheck(cmd) {
    return cmd.enabled && !cmd.cmdwith && cmd.text === "Check position" && enabled()
  }

  // Only a known, enabled inventory command can opt in. Never interpret
  // a cartridge string as a path or infer an instrument from its title.
  const instruments = new Map(["reverse", "temperature", "cardinal", "eight", "degrees"].map(type =>
    ["Use_wr1_" + type, { type, src: new URL("img/instruments/" + type + ".png", document.baseURI).href }]))
  function instrument(item) {
    const checks = item.commands.filter(isCheck)
    return checks.length === 1 ? instruments.get(checks[0].keyword) : undefined
  }

  function icon(row, src, field) {
    if (!row?.isConnected || !field || field.type === "link") return
    const image = new Image()
    image.alt = ""
    image.className = "wig-list-icon"
    image.src = src
    row.querySelector(".mobile-row-icon")?.replaceWith(image)
  }

  // Only display precision the cartridge has already given the player.
  function bearing(type, text) {
    if (type === "degrees") {
      const degrees = parseInt(text, 10)
      return /^\d{1,3}°$/.test(text) && degrees < 360 ? degrees : null
    }
    const index = directions.indexOf(text)
    return index < 0 || (type === "cardinal" && index % 2) ? null : index * 45
  }

  // ShowScreen can replace the whole panel while a reading is animating.
  // Carry the starting band across that redraw for this check only.
  function showTemperature(button, command, level) {
    const liquid = button.querySelector(".wig-liquid")
    const column = liquid.querySelector(".wig-column")
    const src = button.firstChild.src
    const color = i => colors[i] || "#8299a4"
    button.dataset.reading = temperatures[level] || ""
    liquid.style.fill = color(level)
    column.style.transform = height(level)
    command.onclick = () => {
      temperatureCheck = { src, from: level, start: performance.now() }
    }
    const check = temperatureCheck
    if (!check || check.src !== src || level < 0 || matchMedia("(prefers-reduced-motion: reduce)").matches) return
    const elapsed = performance.now() - check.start
    if (elapsed >= 550 || button.lastCheck === check.start && button.lastLevel === level) return
    button.lastCheck = check.start
    button.lastLevel = level
    const timing = { duration: 550, easing: "ease-in-out", delay: -elapsed }
    if (check.from === level) {
      liquid.animate([{ opacity: 1 }, { opacity: .55 }, { opacity: 1 }], timing)
    } else {
      column.animate({ transform: [height(check.from), height(level)] }, timing)
      liquid.animate({ fill: [color(check.from), color(level)] }, timing)
    }
  }

  function detail(screen, item, src, field) {
    // A device build can contain the Lua command and an empty media slot.
    if (!field) {
      field = instrument(item)
      src = field?.src
    }
    const check = () => screen.querySelector("#id-detailscreen-items [data-check-position]")
    let button = screen.querySelector(".wig-instrument")
    if (!field || field.type === "link" || !check()) {
      button?.remove()
      return
    }
    const type = field.type
    const text = screen.querySelector("#id-detailscreen-desc").textContent.trim()
    const level = type === "temperature" ? temperatures.findIndex(t => text.startsWith(t + "!")) : -1
    const gauge = type === "temperature" && (level >= 0 || text === "Check position to take your first reading.")
    if (!button || button.dataset.instrument !== type || button.firstChild.src !== src ||
        gauge !== button.hasAttribute("data-thermometer")) {
      button?.remove()
      button = document.createElement("button")
      button.type = "button"
      button.className = "wig-instrument"
      button.dataset.instrument = type
      button.toggleAttribute("data-thermometer", gauge)
      button.innerHTML = type === "reverse" ? meter : gauge ? thermometer : type === "temperature" ? dial : compass
      const art = new Image()
      art.alt = ""
      art.src = src
      button.prepend(art)
      // The command buttons can be rebuilt on every position update.
      button.onclick = () => check()?.click()
      button.setAttribute("aria-describedby", "id-detailscreen-desc")
      screen.querySelector(".wig-image-container").append(button)
    }
    button.setAttribute("aria-label", screen.querySelector("#id-detailscreen-name").textContent + " · Check position")
    if (type === "reverse") {
      const value = text.match(/^(\d+(?:\.\d+)? (?:m|ft)) from the final$/)?.[1] || "— —"
      const digits = button.querySelector("text")
      digits.setAttribute("font-size", Math.min(18, 119 / value.length))
      digits.textContent = value
    } else if (gauge) {
      showTemperature(button, check(), level)
    } else if (type === "temperature") {
      button.dataset.reading = ["Warmer", "Colder", "Same temperature"].includes(text) ? text : ""
    } else {
      const angle = bearing(type, text)
      const needle = button.querySelector(".wig-needle")
      needle.style.display = angle === null ? "none" : ""
      if (angle !== null) needle.setAttribute("transform", "rotate(" + angle + " 96 96)")
      // The first update paints a preloaded instrument just before Show
      // removes the detail screen's hidden attribute.
      queueMicrotask(() => { if (button.isConnected) heading.attach(button) })
    }
  }

  return { message, isCheck, instrument, icon, detail }
})
