// WebWigo owns the screens and simulated GPS. Only the worker runs the
// cartridge. Every run gets a fresh worker, including a retry after failure.
define(["lib/m_wig", "lib/m_map", "lib/m_gps", "lib/m_rdr"], function(wig, map, gps, reader) {
  const engine = _.extend({}, Backbone.Events)
  let game
  let tracing = false
  let hidden = false
  let retry = 0

  function stop() {
    const previous = game
    game = undefined
    if (!previous) return
    clearInterval(previous.timer)
    map.off("evt-map-set-player-location", previous.remember)
    if (previous.move) {
      gps.off("evt-gps-set-player-location", previous.move)
      gps.off("evt-gps-refresh-location", previous.accuracy)
    }
    // Closing also interrupts a stalled boot or a non-returning Lua callback.
    previous.worker?.close()
  }

  function drawZones(current, zones) {
    const next = new Map()
    for (const zone of zones) {
      const key = JSON.stringify([zone.Name, zone.points, zone.center, zone.visible, zone.active])
      next.set(zone.idx, key)
      if (current.zones.get(zone.idx) === key) continue
      map.RefreshZone({
        idx: zone.idx, name: zone.Name, center: zone.center,
        active: zone.active !== false, visible: zone.visible !== false,
        points: zone.points.map(p => ({ lat: p.Latitude, lng: p.Longitude }))
      })
    }
    for (const idx of current.zones.keys()) {
      if (!next.has(idx)) map.RefreshZone({ idx, active: false })
    }
    current.zones = next
  }

  // Only local, user-supplied source can opt in. The worker must also
  // confirm the format and expose a diagnostics channel for this run.
  function diagnostics(current, state) {
    const builder = state.builder
    if (!current.localSource || !builder) return
    current.builder = true
    for (const text of builder.logs || []) engine.trigger("log", text)
    if (builder.result) engine.trigger("log", builder.result)
    if (builder.error) engine.trigger("log", builder.error, "debug-error")
    if (builder.trace?.length) {
      // Display startup traces when the command prompt is ready to respond.
      if (current.ready) engine.trigger("trace", builder.trace)
      else current.startupTrace.push(...builder.trace)
    }
  }

  function check(events) {
    const error = events.find(event => event.kind === "error")
    if (error) throw new Error(error.text || "Cartridge execution failed.")
  }

  function displayItem(item) {
    item.commands ??= []
    item.description ??= ""
    return item
  }

  async function refresh(current, events) {
    check(events)
    const state = await current.worker.run("catalog")
    if (game !== current) return
    diagnostics(current, state)
    check(state.events)
    drawZones(current, state.zones)
    // Timer polls must not rebuild a scrolling list or clear a typed answer.
    const key = JSON.stringify(state.catalog)
    if (current.catalog !== key) {
      current.catalog = key
      for (const list of Object.values(state.catalog)) {
        list.forEach(displayItem)
      }
      wig.trigger("evt-wig-refresh-objects", state.catalog)
    }
    for (const event of events.concat(state.events)) {
      switch (event.kind) {
        case "screen":
          wig.trigger("evt-wig-showscreen", event.screen, event.idx, event.detail && displayItem(event.detail))
          break
        case "audio": if (event.media != null) wig.PlayAudio(event.media); break
        case "stopAudio": wig.StopAudio(); break
        case "status": wig.trigger("evt-wig-status-text", event.text); break
        case "alert": navigator.vibrate?.(150); break
      }
    }
    if (state.complete && !current.completed) {
      current.completed = true
      wig.trigger("evt-wig-cartridge-complete")
    }
    if (current.promptId === state.promptId) return
    current.promptId = state.promptId
    const prompt = state.prompt
    if (prompt?.kind === "message")
      wig.trigger("evt-wig-messagebox", prompt.text, prompt.media, prompt.first || "OK",
        prompt.second, state.promptZoneName, state.promptId)
    if (prompt?.kind === "input")
      wig.trigger("evt-wig-getinput", prompt.text, prompt.media, prompt.type,
        prompt.choices || [], state.promptZoneName, state.promptId)
  }

  // Keep an action and its display update together, and ignore late replies
  // after Stop, reload, or replacement of the prompt by a newer one.
  function enqueue(current, operation) {
    current.tail = current.tail.then(() => {
      if (game === current) return operation()
    }).catch(error => {
      if (game === current) current.failed(error)
    })
    return current.tail
  }

  function perform(action, text, promptId) {
    const current = game
    if (!current) return Promise.resolve()
    return enqueue(current, async () => {
      if (promptId != null && promptId !== current.promptId) return
      const result = await current.worker.run(action, undefined, 0, 0, 0, 0, text, promptId)
      if (game !== current) return
      diagnostics(current, result)
      await refresh(current, result.events)
    })
  }

  async function start(cartridge, failed) {
    stop()
    const current = { tail: Promise.resolve(), zones: new Map(), startupTrace: [], failed }
    game = current
    // A builder may drag the marker while the worker is booting.
    current.remember = ({ lat, lng }) => { current.moved = { lat, lng } }
    map.on("evt-map-set-player-location", current.remember)
    const url = new URL(window.webwigoAsset("engine/js/foundation-session.mjs"), document.baseURI)
    if (retry) url.searchParams.set("retry", retry)
    try {
      const { openWorkerEngine } = await import(url.href)
      if (game !== current) return
      current.worker = openWorkerEngine()
      await current.worker.run("boot")
    } catch (error) {
      if (game !== current) return
      retry++
      throw new Error("Could not load Wherigo Engine. Try Play again. " + error.message)
    }
    if (game !== current) return
    const bytes = await cartridge.getEngineBytes()
    if (game !== current) return
    current.localSource = cartridge.canSeeCode() && !reader.isRemote()
    const options = current.localSource ? "replace,map,builder" : "replace,map"
    const loaded = await current.worker.run("load", bytes, 0, 0, 0, 0, options)
    if (game !== current) return
    diagnostics(current, loaded)
    check(loaded.events)
    if (loaded.source) {
      cartridge.setRuntimeMetadata(loaded.name, loaded.source)
      wig.useSourceMedia(current.worker)
    }
    drawZones(current, loaded.zones)
    const meta = cartridge.getCartMetaData()
    const here = gps.getPlayerLocation()
    const fixed = !meta.locless && meta.location
    const origin = fixed ? map.StartNearFirstZone(fixed) || fixed : { lat: here.lat, lng: here.lng }
    map.off("evt-map-set-player-location", current.remember)
    map.Start(origin)
    if (current.moved) map.setPlayerLocation(current.moved)
    map.on("evt-map-set-player-location", current.remember)
    if (current.builder && tracing) {
      const response = await current.worker.run("builder-trace", undefined, 0, 0, 0, 0, "1")
      if (game !== current) return
      diagnostics(current, response)
      loaded.events.push(...response.events)
    }
    const result = await current.worker.run("start", undefined,
      ...(gps.IsEnabled() ? [origin.lat, origin.lng, 32] : [360, 360, -1]))
    if (game !== current) return
    diagnostics(current, result)
    await refresh(current, loaded.events.concat(result.events))
    if (game !== current) return
    map.off("evt-map-set-player-location", current.remember)
    // Some builds first report visible geometry on Start. Place the pin
    // before sending the first simulated movement in that case.
    if (fixed && !loaded.zones.length && current.zones.size) {
      const outside = map.StartNearFirstZone(fixed)
      if (outside) {
        map.Start(outside)
        if (current.moved) map.setPlayerLocation(current.moved)
      }
    }
    current.ready = true
    if (current.startupTrace.length) engine.trigger("trace", current.startupTrace.splice(0))
    if (current.builder && hidden) perform("builder-hidden", "1")
    current.move = ({ lat, lng }, accuracy) => {
      enqueue(current, async () => {
        const fix = await current.worker.run("gps", undefined, lat, lng, accuracy)
        if (game !== current) return
        diagnostics(current, fix)
        await refresh(current, fix.events)
      })
    }
    current.accuracy = value => current.move(gps.getPlayerLocation(), value)
    gps.on("evt-gps-set-player-location", current.move)
    gps.on("evt-gps-refresh-location", current.accuracy)
    current.timer = setInterval(() => {
      if (current.polling) return
      current.polling = true
      enqueue(current, () => refresh(current, [])).finally(() => { current.polling = false })
    }, 500)
  }

  function setTrace(enabled) {
    tracing = enabled
    if (game?.ready && game.builder) perform("builder-trace", enabled ? "1" : "0")
  }

  map.on("evt-map-show-hidden", enabled => {
    hidden = enabled
    if (game?.ready && game.builder) perform("builder-hidden", enabled ? "1" : "0")
  })

  function evaluate(command) {
    if (!game?.ready || !game.builder) {
      engine.trigger("log", "Lua commands require a local source cartridge and a developer build of Wherigo Engine.", "debug-error")
      return
    }
    if (command.length > 4096 || /[\x00\x1b]/.test(command)) {
      engine.trigger("log", "Lua commands can contain up to 4096 characters and no NUL or escape bytes.", "debug-error")
      return
    }
    return perform("builder-eval", command)
  }

  return Object.assign(engine, { start, stop, perform, setTrace, evaluate })
})
