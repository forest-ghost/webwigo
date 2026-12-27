// Only fixed player labels and numeric diagnostics enter this short, in-memory
// history. Never collect console output, stack traces, answers, URLs or GPS fixes.
;(function () {
  const player = document.currentScript.dataset.player
  const byId = id => document.getElementById(id)
  const dialog = byId("problem-report")
  const notes = byId("report-notes"), include = byId("report-include")
  const preview = byId("report-preview"), result = byId("report-result")
  function showResult(message) {
    result.textContent = message
    if (dialog.open) result.scrollIntoView({block:"nearest"})
  }
  const send = byId("report-send")
  const history = [], errors = []
  let title = "", fileInfo = "", details = "", optionalTitle = "", submission
  const clean = s => typeof s === "string" ? s.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g," ").trim() : ""

  // Only the two standalone releases of each player can queue diagnostics.
  // Local builds, other previews and embedded players remain manual.
  const toggle = byId("id-auto-reports")
  const notice = byId("auto-report-notice")
  const host = player === "Explorer" ? "wherigo-explorer.pages.dev" : "webwigo.pages.dev"
  const sandbox = location.origin === "https://sandbox." + host
  const canReportAutomatically = !!toggle && !!notice && window.top === window &&
    (sandbox || location.origin === "https://" + host)
  const preference = "player.autoReports.v1"
  const pendingKey = preference + ".pending"
  const recentKey = preference + ".recent"
  let enabled = false, sending = false, timer, retries = 0, active
  const ttl = 24 * 60 * 60 * 1000

  function read(key) {
    try {
      const items = JSON.parse(localStorage.getItem(key))
      return Array.isArray(items) ? items.filter(item => item?.time > Date.now()-ttl).slice(-8) : []
    } catch { return [] }
  }
  function save(key, items) {
    if (items.length) localStorage.setItem(key, JSON.stringify(items))
    else localStorage.removeItem(key)
  }
  function refreshPreference() {
    enabled = false
    try {
      enabled = canReportAutomatically && localStorage.getItem(preference) !== "off"
      if (!enabled && canReportAutomatically) {
        clearTimeout(timer)
        active?.abort()
        save(pendingKey, [])
        save(recentKey, [])
      }
    } catch {}
    toggle.setAttribute("aria-pressed", String(enabled))
    notice.textContent = "Automatic error reports are " + (enabled ? "on" : "off") + ". Change in Settings."
    if (enabled) schedule(1000)
  }
  function schedule(delay) {
    if (!enabled || sending) return
    clearTimeout(timer)
    timer = setTimeout(() => flush().catch(() => {}), delay)
  }
  async function flush() {
    if (!enabled || sending || !navigator.onLine || localStorage.getItem(preference) === "off") return
    const queue = read(pendingKey)
    save(pendingKey, queue)
    const body = queue[0]?.body
    if (!body) return
    sending = true
    active = new AbortController()
    let done = false
    try {
      const response = await post(body, active)
      // Malformed submissions cannot be fixed by retrying. A lost receipt
      // keeps its original ID and can safely be retried by another tab.
      done = [400,403,413,415].includes(response.status) ||
        (response.ok && response.json.received === body.id)
    } catch {
      // A failed report must never itself cause an error report.
    } finally {
      sending = false
      active = null
    }
    if (!enabled) return
    if (done) {
      retries = 0
      save(pendingKey, read(pendingKey).filter(row => row.body.id !== body.id))
      if (read(pendingKey).length) schedule(1000)
    } else if (retries < 3) schedule([15000,60000,300000][retries++])
  }
  if (canReportAutomatically) {
    toggle.parentElement.hidden = notice.hidden = false
    refreshPreference()
    toggle.addEventListener("click", () => {
      try { localStorage.setItem(preference, enabled ? "off" : "on") } catch {}
      refreshPreference()
    })
    window.addEventListener("storage", event => {
      if (event.key === preference || !event.key) refreshPreference()
    })
    const retry = () => { retries = 0; schedule(250) }
    window.addEventListener("online", retry)
    window.addEventListener("pageshow", retry)
    document.addEventListener("visibilitychange", () => { if (!document.hidden) retry() })
  }

  // Build a separate allowlisted payload. The manual form, its note, original
  // exception message, metadata, console and selected file never enter it.
  function automatic(category, cause, resource) {
    if (!enabled) return
    const time = Date.now()
    const key = category + " " + cause
    try {
      const recent = read(recentKey).filter(row => time-row.time < 900000)
      const queue = read(pendingKey)
      if (recent.some(row => row.key === key) || recent.length >= 6 || queue.length >= 6) return
      const numbers = []
      // Directory validator reasons may include record numbers. Reconstruct
      // only the numeric fields, never copy a free-form error string.
      for (const reason of resource?.reasons || []) {
        const entry = /^Record #(\d+) starts (?:outside the file|inside the header) at byte (\d+)$/.exec(reason)
        if (entry) numbers.push("record="+entry[1], "start="+entry[2])
      }
      for (const name of ["fileSize","count","minimum","lowest","highest","offset","expected","available","id","affected"]) {
        if (Number.isSafeInteger(resource?.[name])) numbers.push(name+"="+resource[name])
      }
      const details = [snapshot(category),"Failure: "+cause, numbers.join(" ")].filter(Boolean).join("\n")
      const body = {id:crypto.randomUUID(),category,details,note:"",cartridge:""}
      save(pendingKey, [...queue,{time,body}])
      save(recentKey, [...recent,{time,key}])
      schedule(300)
    } catch {
      // Disabled or full browser storage must not interrupt the game.
    }
  }

  async function post(body, controller) {
    const timeout = setTimeout(() => controller.abort(), 12000)
    try {
      // Only the named standalone WebWigo sandbox needs cross-origin delivery.
      const direct = canReportAutomatically && sandbox && player === "WebWigo"
      const endpoint = direct ? "https://sandbox.wherigo-explorer.pages.dev/api/problem-report" : "/api/problem-report"
      const response = await fetch(endpoint, {
        method:"POST", headers:{"Content-Type":"application/json"}, body:JSON.stringify(body),
        credentials:"omit", referrerPolicy:"origin", mode:direct ? "cors" : "same-origin", redirect:"error",
        signal:controller.signal
      })
      return {status:response.status,ok:response.ok,json:await response.json()}
    } finally {
      clearTimeout(timeout)
    }
  }

  const categories = new Map([
    ["Script","script"], ["Unhandled request","script"], ["Player startup","startup"],
    ["Cartridge link","load"], ["Open GWZ","load"], ["Engine","engine"],
    ["Start game","engine"], ["Player action","engine"], ["Cartridge runtime","runtime"],
    ["Autosave","save"], ["Save progress","save"], ["Resume game","resume"],
    ["Read saved game","resume"], ["Resume","resume"], ["Offline setup","offline"]
  ])

  function action(label) {
    if (label === history.at(-1) || !["Load","Poster","Resume","Play","Answer","Message","Command","Save"].includes(label)) return
    history.push(label)
    if (history.length > 5) history.shift()
  }

  function failure(label, error, location) {
    const category = categories.get(label)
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
    if (location && typeof location === "string" && /^js\/(?:lib\/|app\/)?[\w-]+\.m?js:\d+:\d+$/.test(location)) label += " at " + location
    if (errors.at(-1) !== label) errors.push(label)
    if (errors.length > 3) errors.shift()
    if (category) automatic(category,label)
  }

  window.playerReport = {
    action, failure,
    loadFailure(message, code, resource) {
      failure(message)
      const cause = resource?.reasons ? "Invalid GWC directory" : resource ? "Incomplete GWC resource" :
        /^ERR_[A-Z_]{1,48}$/.test(code) ? code : "Cartridge read failed"
      automatic("load",cause,resource)
    },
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
          /^\/js\/(?:lib\/m_(?:gui|emu|scr|engine|rdr|gwc|wig|gps|tpl)|app\/(?:load|app0|app1|gpsr|mobile)|startup|layout|player-ui|skins|foundation-session)\.m?js$/.test(url.pathname))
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

  function snapshot(auto = false) {
    const build = document.querySelector(".explorer-version")?.textContent ||
      document.querySelector('meta[name="webwigo-assets"]')?.content || "Local build"
    const revision = build.match(/^(?:Sandbox )?v[0-9.]+\+(?:[a-f0-9]{7,40}|local)\b|^[a-f0-9]{16}$/)?.[0]
    const lines = [player+" "+(auto ? revision || "Local build" : build), device(), "Screen: "+(auto === "load" ? "Load error" : screen())]
    const gps = byId("id-gps-status")?.dataset.state
    const cache = byId("id-offline-status")?.dataset.state
    if (["live","searching","coarse","denied","timeout","unavailable","unsupported","insecure","override"].includes(gps))
      lines.push("GPS: "+gps)
    if (["ready","failed","downloading"].includes(cache)) lines.push("Offline player: "+cache)
    if (history.length) lines.push("Recent: "+history.join(" > "))
    if (auto) return lines.join("\n")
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
    dialog.querySelector(".report-body").scrollTop = 0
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
      if (dialog.open && full() === text) showResult("Report copied.")
    } catch {
      if (!dialog.open || full() !== text) return
      preview.textContent = text
      window.getSelection()?.selectAllChildren(preview)
      showResult("Select and copy the report above.")
    }
  })

  send.addEventListener("click", async () => {
    if (send.disabled) return
    if (!navigator.onLine) {
      showResult("Offline. Copy your report or reconnect and tap Send report.")
      return
    }
    const data = {note:note(), cartridge:cartridge(), details}
    if (!submission || submission.note !== data.note || submission.cartridge !== data.cartridge)
      submission = {id:crypto.randomUUID(), ...data}
    const pending = submission
    send.disabled = notes.readOnly = include.disabled = true
    send.textContent = "Sending..."
    result.textContent = ""
    try {
      const response = await post(pending, new AbortController())
      if (!response.ok || response.json.received !== pending.id) throw Error()
      if (submission !== pending) return
      send.textContent = "Sent"
      showResult("Report received. Reference " + pending.id.slice(0,8) + ".")
    } catch {
      if (submission !== pending) return
      send.disabled = notes.readOnly = include.disabled = false
      send.textContent = "Send report"
      showResult("Delivery unconfirmed. Try again or copy your report.")
    }
  })
})()
