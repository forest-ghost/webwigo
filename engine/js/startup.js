(function() {
  var assetVersion = document.querySelector('meta[name="webwigo-assets"]').content
  window.webwigoAsset = function(path) {
    return assetVersion ? path + "?v=" + assetVersion : path
  }
  window.webwigoAssetVersion = assetVersion

  // Restore the preference before the menu becomes interactive.
  const preference = "wherigo.completionStyle"
  const select = document.getElementById("id-completion-style")
  try {
    const saved = localStorage.getItem(preference)
    if (Array.from(select.options).some(option => option.value === saved)) select.value = saved
  } catch {}
  select.closest("label").addEventListener("click", event => event.stopPropagation())
  select.addEventListener("change", () => {
    try { localStorage.setItem(preference, select.value) } catch {}
  })

  // First visits have no installed build. Keep the ordinary offline setup
  // in the player and check existing installs while the globe is animating.
  async function checkForUpdate() {
    var update = document.getElementById("id-update-status")
    try {
      if (!navigator.serviceWorker?.controller) return false
      var session = await import("./foundation-session.mjs")
      return await session.updateOnLaunch(() => { update.hidden = false })
    } catch {
      // Browsers with storage disabled can refuse service worker access.
      return false
    } finally {
      update.hidden = true
    }
  }
  window.explorerLaunchUpdate = checkForUpdate()

  var status = document.getElementById("id-player-status")
  var retry = document.getElementById("id-player-retry")
  var load = document.getElementById("id-tab-btn-load")
  load.disabled = true
  var timeout = setTimeout(window.webwigoStartupFailed = function() {
    clearTimeout(timeout)
    load.disabled = true
    if (window.explorerSplashDone) window.explorerSplashDone(true)
    status.hidden = false
    status.firstElementChild.textContent = "WebWigo could not start. Check your connection and reload."
    retry.hidden = false
  }, document.documentElement.hasAttribute("data-launch-updates") ? 45000 : 15000)
  retry.addEventListener("click", function() { window.location.reload() })
  window.webwigoStartupReady = function() {
    clearTimeout(timeout)
    status.hidden = true
    load.disabled = false
    if (window.explorerSplashDone) window.explorerSplashDone()
  }
})()
