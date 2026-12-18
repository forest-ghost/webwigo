(function() {
  var assetVersion = document.querySelector('meta[name="webwigo-assets"]').content
  window.webwigoAsset = function(path) {
    return assetVersion ? path + "?v=" + assetVersion : path
  }
  window.webwigoAssetVersion = assetVersion

  // A same-origin frame can opt in once. Standalone visits load no adapter.
  var complete
  var ready = new Promise(function(resolve) { complete = resolve })
  var connected = false
  if (window.parent !== window) {
    window.WebWigo = {
      apiVersion: 1,
      assets: assetVersion,
      connect: async function(options) {
        if (connected) throw Error("Already connected")
        connected = true
        if (!await ready) throw Error("WebWigo could not start.")
        var connect = await new Promise(function(resolve, reject) {
          require(["app/embed"], resolve, reject)
        })
        return connect(options || {})
      }
    }
  }

  var status = document.getElementById("id-player-status")
  var retry = document.getElementById("id-player-retry")
  var load = document.getElementById("id-tab-btn-load")
  load.disabled = true
  var timeout = setTimeout(window.webwigoStartupFailed = function() {
    clearTimeout(timeout)
    load.disabled = true
    document.getElementById("id-start").hidden = true
    status.hidden = false
    status.firstElementChild.textContent = "WebWigo could not start. Check your connection and reload."
    retry.hidden = false
    complete(false)
  }, 25000)
  retry.addEventListener("click", function() { window.location.reload() })
  window.webwigoStartupReady = function() {
    clearTimeout(timeout)
    status.hidden = true
    load.disabled = false
    complete(true)
  }

  // The cartridge types the file chooser offers. iPad Safari can identify
  // itself as a Mac in desktop browsing mode, and iOS needs a recognized
  // non-media type for its Files picker even when it cannot resolve the
  // cartridge extensions.
  var isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  window.webwigoCartridgeTypes = ".lua,.gwz,.gwc" + (isAppleMobile ? ",application/octet-stream" : "")

  // The start card's Choose file works while the rest of WebWigo is still
  // downloading, so the player can look for the cartridge in the meantime.
  // A file chosen or dropped early waits here, and start.js opens it once
  // the player is ready.
  var start = document.getElementById("id-start")
  var choose = document.getElementById("id-start-choose")
  var early = { asked: false, file: undefined, done: false, open: undefined }
  var input = document.createElement("input")
  input.type = "file"
  input.accept = window.webwigoCartridgeTypes
  input.hidden = true
  input.tabIndex = -1
  input.setAttribute("aria-hidden", "true")
  document.body.appendChild(input)
  start.hidden = false

  // The Lua engine is the largest download, so it starts as soon as the
  // player goes looking for a cartridge. m_lua.js picks this download up.
  function preloadEngine() {
    if (window.webwigoEngineDownload)
      return
    window.webwigoEngineDownload = fetch(window.webwigoAsset("js/lib/lua.vm.js"))
    // A failure is reported when Play needs the engine, not here.
    window.webwigoEngineDownload.catch(function() {})
  }
  function hold(file) {
    if (!file)
      return
    if (early.open)
      return early.open(file)
    early.file = file
    if (retry.hidden)
      status.firstElementChild.textContent = "Loading WebWigo… " + file.name + " opens when it is ready."
  }
  function onChoose() {
    if (early.done)
      return
    early.asked = true
    input.click()
    preloadEngine()
  }
  function hasFiles(event) {
    var types = event.dataTransfer && event.dataTransfer.types
    return !!types && Array.prototype.indexOf.call(types, "Files") >= 0
  }
  function onDrag(event) {
    // Without this the browser would leave WebWigo to show the dropped file.
    if (!early.done && hasFiles(event))
      event.preventDefault()
  }
  function onDrop(event) {
    if (early.done || !hasFiles(event))
      return
    event.preventDefault()
    early.asked = true
    preloadEngine()
    hold(event.dataTransfer.files[0])
  }
  choose.addEventListener("click", onChoose)
  input.addEventListener("change", function() { hold(input.files[0]) })
  window.addEventListener("dragover", onDrag)
  window.addEventListener("drop", onDrop)

  // Called once by start.js with the function that opens a cartridge. A file
  // already chosen opens now, and one still being looked for when WebWigo
  // finishes loading opens as soon as it is picked. Returns whether the
  // player asked for a file at all.
  window.webwigoTakeEarlyChoice = function(open) {
    early.done = true
    early.open = open
    choose.removeEventListener("click", onChoose)
    window.removeEventListener("dragover", onDrag)
    window.removeEventListener("drop", onDrop)
    if (early.file)
      open(early.file)
    early.file = undefined
    return early.asked
  }
})()