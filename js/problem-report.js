// Only fixed player labels and numeric diagnostics enter this short, in-memory
// history. Never collect console output, stack traces, answers, URLs or GPS fixes.
;(function () {
  const player = document.currentScript.dataset.player
  const byId = id => document.getElementById(id)
  const dialog = byId("problem-report")
  const notes = byId("report-notes"), include = byId("report-include")
  const preview = byId("report-preview"), result = byId("report-result")
  const send = byId("report-send")
  const history = [], errors = []
  let title = "", fileInfo = "", details = "", optionalTitle = "", submission
  const clean = s => typeof s === "string" ? s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim() : ""

  function action(label) {
    if (label === history.at(-1)) return
    history.push(label)
    if (history.length > 5) history.shift()
  }

  function failure(label, error, location) {
    const name = error?.name
    if (["TypeError","SyntaxError","ReferenceError","RangeError","NetworkError","TimeoutError",
         "SaveConflictError","QuotaExceededError","SecurityError","InvalidStateError","DataCloneError"].includes(name))
      label += " (" + name + ")"
    const text = typeof error === "string" ? error : error?.message
    if (typeof text === "string") {
      if (text.startsWith("The player engine took too long")) label += " (engine timeout)"
      if (text.startsWith("The cartridge stopped responding")) label += " (cartridge timeout)"
      const lua = text.match(/(?:\.lua|\[string "[^"]{1,80}"\]):(\d{1,7}):/)
      if (lua) label += " (Lua line " + lua[1] + ")"
    }
    if (location) label += " at " + location
    if (errors.at(-1) !== label) errors.push(label)
    if (errors.length > 3) errors.shift()
  }

  window.playerReport = {
    action, failure,
    begin() {
      title = fileInfo = ""
      history.length = errors.length = 0
      action("Load")
    },
    loaded(meta) {
      if (meta && clean(meta.name))
        title = [clean(meta.name).slice(0,100), clean(meta.version).slice(0,30)].filter(Boolean).join(" / ")
      action("Poster")
    },
    // Formatted by the local GWC validator, using numeric fields only.
    resource(summary) {
      fileInfo = summary
      return size => { if (fileInfo === summary) fileInfo += "\nFile stream " + size }
    }
  }
  window.addEventListener("error", event => {
    let location
    if (event.filename && event.lineno) {
      let url
      try { url = new URL(event.filename, document.baseURI) } catch {}
      if (url?.origin === window.location.origin &&
          /^\/js\/(?:lib\/m_(?:gui|emu|scr|engine|rdr|gwc|wig|gps|tpl)|app\/(?:load|app0|gpsr|mobile)|startup|layout|player-ui|skins|foundation-session)\.m?js$/.test(url.pathname))
        location = url.pathname.slice(1) + ":" + event.lineno + ":" + event.colno
    }
    failure("Script", event.error, location)
  })
  window.addEventListener("unhandledrejection", event => failure("Unhandled request", event.reason))

  function screen() {
    for (const [id,label] of Object.entries({
      "id-player-retry":"Startup", "id-load-err":"Load error", "id-lua-notice-ok":"Engine error",
      "id-getinput":"Question", "id-messagebox":"Message", "id-splashscreen":"Poster",
      "id-detailscreen":"Details", "id-listscreen":"List", "id-start":"Welcome",
      "skin-home":"Skins", "id-emap":"Map", "id-mainscreen":"Cartridge"
    })) {
      const el = byId(id)
      if (el?.getClientRects().length && getComputedStyle(el).visibility === "visible") return label
    }
    return "Player"
  }

  function device() {
    const ua = navigator.userAgent
    const ios = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
    const os = ios ? "iOS" : ["Android","Windows","Mac","Linux"].find(x=>ua.includes(x)) || "Other"
    const browser = /(Edg(?:iOS|A)?|GSA|CriOS|Chrome|FxiOS|Firefox|Version)\/(\d+)/.exec(ua)
    const family = {CriOS:"Chrome",GSA:"Google",FxiOS:"Firefox",Version:"Safari"}[browser?.[1]] || browser?.[1]
    return [os, family ? family+" "+browser[2] : "Browser", innerWidth+"x"+innerHeight,
      document.documentElement.dataset.theme === "dark" ? "dark" : "light", navigator.onLine ? "online" : "offline"].join(" / ")
  }

  function snapshot() {
    const build = document.querySelector(".explorer-version")?.textContent ||
      document.querySelector('meta[name="webwigo-assets"]')?.content || "Local build"
    const lines = [player+" "+build, device(), "Screen: "+screen()]
    const gps = byId("id-gps-status")?.dataset.state
    const cache = byId("id-offline-status")?.dataset.state
    if (["live","searching","coarse","denied","timeout","unavailable","unsupported","insecure","override"].includes(gps))
      lines.push("GPS: "+gps)
    if (["ready","failed","downloading"].includes(cache)) lines.push("Offline player: "+cache)
    if (history.length) lines.push("Recent: "+history.join(" > "))
    if (errors.length) lines.push("Recent errors: "+errors.join(" / "))
    if (fileInfo) lines.push(fileInfo)
    return lines.join("\n").slice(0,1600)
  }

  const cartridge = () => include.checked ? optionalTitle : ""
  const technical = () => details + (cartridge() ? "\nCartridge: " + cartridge() : "")
  const note = () => notes.value.trim().replace(/[\x00-\x08\x0b-\x1f\x7f]/g,"")
  const full = () => [note(), technical()].filter(Boolean).join("\n\n")
  function update() {
    preview.textContent = technical()
    result.textContent = ""
  }

  // Freeze the preview while the game continues in the background.
  document.addEventListener("click", event => {
    if (!event.target.closest("[data-report-problem]") || dialog.open) return
    details = snapshot()
    optionalTitle = title
    byId("report-game").hidden = !optionalTitle
    notes.value = ""
    include.checked = false
    submission = undefined
    send.disabled = notes.readOnly = include.disabled = false
    send.textContent = "Send report"
    update()
    dialog.showModal()
    dialog.scrollTop = 0
  })
  notes.addEventListener("input", update)
  include.addEventListener("change", update)
  function clearReport() {
    submission = undefined
    preview.textContent = notes.value = details = optionalTitle = result.textContent = ""
    include.checked = false
  }
  byId("report-close").addEventListener("click", () => {
    clearReport()
    dialog.close()
  })
  dialog.addEventListener("close", () => { if (!dialog.open) clearReport() })

  byId("report-copy").addEventListener("click", async () => {
    const text = full()
    try {
      await navigator.clipboard.writeText(text)
      if (dialog.open && full() === text) result.textContent = "Report copied."
    } catch {
      if (!dialog.open || full() !== text) return
      preview.textContent = text
      window.getSelection()?.selectAllChildren(preview)
      result.textContent = "Select and copy the report above."
    }
  })

  send.addEventListener("click", async () => {
    if (send.disabled) return
    if (!navigator.onLine) {
      result.textContent = "Offline. Copy your report or reconnect and tap Send report."
      return
    }
    const data = {note:note(), cartridge:cartridge(), details}
    if (!submission || submission.note !== data.note || submission.cartridge !== data.cartridge)
      submission = {id:crypto.randomUUID(), ...data}
    const pending = submission
    send.disabled = notes.readOnly = include.disabled = true
    send.textContent = "Sending..."
    result.textContent = ""
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 12000)
    try {
      const response = await fetch("/api/problem-report", {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(pending),
        credentials:"omit", referrerPolicy:"origin", mode:"same-origin", redirect:"error",
        signal:controller.signal
      })
      if (!response.ok || (await response.json()).received !== pending.id) throw Error()
      if (submission !== pending) return
      send.textContent = "Sent"
      result.textContent = "Report received. Reference " + pending.id.slice(0,8) + "."
    } catch {
      if (submission !== pending) return
      send.disabled = notes.readOnly = include.disabled = false
      send.textContent = "Send report"
      result.textContent = "Delivery unconfirmed. Try again or copy your report."
    } finally {
      clearTimeout(timer)
    }
  })
})()
