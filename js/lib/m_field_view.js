// Optional field media presentation. See lib/field-media.LICENSE.
define([], function() {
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

  function detail(img, field) {
    const screen = img.closest("#id-detailscreen")
    const check = () => screen.querySelector("#id-detailscreen-items [data-check-position]")
    let button = screen.querySelector(".wig-instrument")
    if (!field || field.type === "link" || !check()) {
      button?.remove()
      return
    }
    const type = field.type
    if (!button || button.dataset.instrument !== type || button.firstChild.src !== img.src) {
      button?.remove()
      button = document.createElement("button")
      button.type = "button"
      button.className = "wig-instrument"
      button.dataset.instrument = type
      button.innerHTML = type === "reverse" ? meter : type === "temperature" ? dial : compass
      const art = new Image()
      art.alt = ""
      art.src = img.src
      button.prepend(art)
      // The command buttons can be rebuilt on every position update.
      button.onclick = () => check()?.click()
      button.setAttribute("aria-describedby", "id-detailscreen-desc")
      img.after(button)
    }
    button.setAttribute("aria-label", screen.querySelector("#id-detailscreen-name").textContent + " · Check position")
    const text = screen.querySelector("#id-detailscreen-desc").textContent.trim()
    if (type === "reverse") {
      const value = text.match(/^(\d+(?:\.\d+)? (?:m|ft)) from the final$/)?.[1] || "— —"
      const digits = button.querySelector("text")
      digits.setAttribute("font-size", Math.min(18, 119 / value.length))
      digits.textContent = value
    } else if (type === "temperature") {
      button.dataset.reading = ["Warmer", "Colder", "Same temperature"].includes(text) ? text : ""
    } else {
      const angle = bearing(type, text)
      const needle = button.querySelector(".wig-needle")
      needle.style.display = angle === null ? "none" : ""
      if (angle !== null) needle.setAttribute("transform", "rotate(" + angle + " 96 96)")
    }
  }

  return { message, isCheck, icon, detail }
})
