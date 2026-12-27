/*
    Copyright (C) 2019 Nicolas Bertin

    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

define(["lib/m_rdr", "lib/m_wig", "lib/m_gps", "lib/m_gui", "lib/m_map"], function(reader, wig, gps, gui, map) {
  const player = _.extend({}, Backbone.Events)
  const storage = import(new URL("js/foundation-save.mjs", document.baseURI))
  const session = import(new URL("js/foundation-session.mjs", document.baseURI))
  const authorLab = new URLSearchParams(location.search).get("authorLab") === "1"
    ? import(new URL("author-lab.mjs",document.baseURI)).catch(() => null) : null
  const offlineStatus = document.getElementById("id-offline-status")
  const labels = {downloading: "Preparing offline", ready: "Offline ready", failed: "Offline setup failed"}
  function showOffline(state) {
    offlineStatus.textContent = labels[state]
    offlineStatus.dataset.state = state
  }
  offlineStatus.hidden = true
  let game
  let statusTimer

  function status(text, temporary = false) {
    clearTimeout(statusTimer)
    const notice = $("#id-save-status")
    notice.children("span").text(text).scrollTop(0)
    notice.prop("hidden", !text)
    if (temporary) statusTimer = setTimeout(() => status(""), 3500)
  }

  $(document).on("click", "#id-save-status", () => status(""))

  const cover = document.getElementById("welcome-cover")
  const mapStatus = offlineStatus.parentElement
  let previewUrl
  function clearCover() {
    document.body.classList.remove("has-poster")
    document.body.style.removeProperty("--poster-photo")
    document.body.style.removeProperty("--poster-ratio")
    cover.hidden = true
    cover.removeAttribute("src")
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    previewUrl = undefined
  }
  cover.onload = () => {
    cover.hidden = !cover.getAttribute("src")
    // Use the same image for the complete poster and full-screen background.
    if (!cover.hidden && document.body.dataset.welcome === "selected" &&
        cover.naturalWidth && cover.naturalHeight) {
      document.body.style.setProperty("--poster-photo", 'url("' + cover.src + '")')
      document.body.style.setProperty("--poster-ratio", cover.naturalWidth / cover.naturalHeight)
      document.body.classList.add("has-poster")
    }
  }
  cover.onerror = () => { cover.hidden = true }

  async function showSavedCover() {
    const bytes = await (await storage).readCartridge()
    if (!bytes || document.body.dataset.welcome !== "saved") return
    const {name,image} = await reader.preview(bytes instanceof Blob ? bytes : new Blob([bytes]))
    if (document.body.dataset.welcome !== "saved") return
    if (name) $("#id-start-title").text(name)
    if (image) {
      previewUrl = URL.createObjectURL(image)
      cover.src = previewUrl
    }
  }

  function controls(current) {
    $("#id-save-game").prop("disabled", !current?.playing || current.pendingPrompt)
  }

  function reset() {
    const previous = game
    game = undefined
    if (previous) {
      previous.cancelRecovery?.()
      clearInterval(previous.timer)
      previous.worker?.close()
      previous.journal?.close()
      previous.recorder?.close()
    }
    gps.SetPlaying(false)
    if (gps.IsEnabled()) gps.Stop()
    wig.Reset()
    map.Reset()
    gui.Reset()
    controls()
  }

  function queue(current, operation) {
    const job = current.tail.then(() => game === current ? operation() : undefined)
    current.tail = job.catch(error => {
      if (game !== current) return
      if (error.name === "SaveConflictError") player.Stop()
      else if (current.worker?.failed) player.Start()
      status(error.message)
    })
    return job
  }

  function display(current, snapshot) {
    const nextMap = new Map()
    for (const zone of snapshot.zones) {
      const shape = JSON.stringify([zone.Name, zone.points])
      nextMap.set(zone.idx, shape)
      if (current.zoneIds.get(zone.idx) === shape) continue
      map.RefreshZone({
        idx: zone.idx, name: zone.Name, visible: true, active: true,
        points: zone.points.map(point => ({lat: point.Latitude, lng: point.Longitude}))
      })
    }
    for (const idx of current.zoneIds.keys()) {
      if (!nextMap.has(idx)) map.RefreshZone({idx, active: false})
    }
    current.zoneIds = nextMap
    const catalog = snapshot.catalog
    for (const entries of Object.values(catalog)) {
      for (const item of entries) item.commands ??= []
    }
    const fingerprint = JSON.stringify(catalog)
    const updated = current.fingerprint !== fingerprint
    if (updated) {
      wig.trigger("evt-wig-refresh-objects", catalog)
      current.fingerprint = fingerprint
    }
    return updated
  }

  function events(result) {
    for (const event of result.events) {
      switch (event.kind) {
        case "messageOrigin":
          console.info("Wherigo message origin", event)
          break
        case "screen":
          wig.ShowScreen(event.screen, event.idx)
          break
        case "audio":
          if (event.media != null) wig.PlayAudio(event.media)
          break
        case "stopAudio":
          wig.StopAudio()
          break
        case "alert":
          navigator.vibrate?.(150)
          break
        case "status":
          wig.trigger("evt-wig-status-text", event.text)
          break
        case "error":
          status(event.text)
          break
      }
    }
  }

  function locationArgs(fix = gps.getPlayerLocation()) {
    return Number.isFinite(fix.accuracy) ? [fix.lat, fix.lng, fix.accuracy, fix.altitude || 0] : [360, 360, -1, 0]
  }

  function runStep(worker, step, promptId) {
    // Older opening journals ran OnStart before the first fix reached Lua.
    const action = step.action === "start" && !step.openingFix ? "start-legacy" : step.action
    return worker.run(action, undefined, ...(step.location || [undefined, undefined, undefined, undefined]), step.text, promptId)
  }

  async function loadEngine(current) {
    if (current.conversation)
      return current.worker.run("load-conversation", current.engineBytes, undefined, undefined, undefined, undefined, JSON.stringify(current.conversation))
    const trace = current.recorder || new URLSearchParams(location.search).get("tracePrompts") === "1"
    const options = [current.promptMode, current.driftMode, current.recordActions && "record-actions", ["navigation","progress","pages","quizzes"].includes(current.driftMode) && "notices"].filter(Boolean).join(",")
    const loaded = await current.worker.run(trace ? "load-traced" : "load", current.engineBytes, undefined, undefined, undefined, undefined, options)
    if (current.driftMode === "hybrid" && loaded.reading?.version !== 2)
      throw Error("This build needs the updated reading beta engine. Open the conversation lab to play.")
    return loaded
  }

  function showPrompt(current, snapshot) {
    if (current.promptId === snapshot.promptId) {
      if (snapshot.promptCopies > 1)
        $("#id-messagebox .wig-prompt-copies, .zone-message:not(.answered) .wig-prompt-copies").text(snapshot.promptCopies + " matching notices").prop("hidden", false)
      return
    }
    current.promptId = snapshot.promptId
    current.prompt = snapshot.prompt
    const prompt = snapshot.prompt
    if (snapshot.reading) {
      // Stamp the decision on the actual step. Never recompute it on replay.
      const duration = snapshot.reading.durationMs ?? Math.min(30000, Math.max(8000, 5000 + 100 * (prompt?.text || "").length))
      current.readUntil = Date.now() + duration
    }
    if (prompt?.kind === "message")
      wig.trigger("evt-wig-messagebox", prompt.text, prompt.media, prompt.first || "OK", prompt.second, undefined, snapshot.promptId, snapshot.promptCopies, snapshot.promptVideo)
    if (prompt?.kind === "input")
      wig.trigger("evt-wig-getinput", prompt.text, prompt.media, prompt.type, prompt.choices || [], undefined, snapshot.promptId)
  }

  // A different repeat decision can change which subsequent reply is valid.
  // Compare that decision too, without persisting worker-specific prompt IDs.
  const promptEvents = result => result.events.filter(event =>
    ["input","message","conversationRepeat","conversationPending","counterShared","readingContinued","readingHeld","readingReleased"].includes(event.kind) ||
    (event.kind === "conversationDistinct" && event.afterReply))
    .map(event => event.kind.startsWith("conversation") ? {kind:event.kind,hasItem:event.hasItem,afterReply:event.afterReply} : event)

  function saveBlocked(current) {
    return current.saveBlocked || current.retriesPending || current.journal?.failed
  }

  // Native modal controls keep the poster and running engine mounted. Nothing
  // is replayed on Retry unless an input receipt actually failed to commit.
  function recoveryChoice(current, error) {
    current.saveBlocked = true
    current.worker.pauseTimers(true)
    const conflict = error.name === "SaveConflictError"
    const dialog = document.createElement("dialog")
    dialog.dataset.saveState = "blocked"
    dialog.style.cssText = "margin:auto;max-width:min(90vw,380px);padding:20px;border:0;border-radius:14px;color:#142842;background:white"
    dialog.setAttribute("aria-label", "Adventure progress is not saved")
    const title = document.createElement("h2")
    title.textContent = conflict ? "Adventure changed" : "Saving unavailable"
    const message = document.createElement("p")
    message.setAttribute("role", "alert")
    message.textContent = conflict
      ? "Progress changed in another tab. Return to the cartridge and resume the latest save."
      : error.name === "QuotaExceededError"
        ? "Device storage is full. Free space without clearing WebWigo data, then retry saving."
        : "Progress could not be written. Check device storage and retry. Your last committed save has not been replaced by this failed write."
    const retry = document.createElement("button")
    retry.type = "button"
    retry.textContent = "Retry saving"
    retry.hidden = conflict
    const leave = document.createElement("button")
    leave.type = "button"
    leave.textContent = "Return to cartridge"
    for (const button of [retry,leave]) button.style.cssText = "min-height:44px;width:100%;margin-top:6px"
    dialog.append(title,message,retry,leave)
    document.body.append(dialog)
    return new Promise(resolve => {
      function finish(again) {
        current.cancelRecovery = undefined
        dialog.close()
        dialog.remove()
        resolve(again)
      }
      current.cancelRecovery = () => finish(false)
      dialog.addEventListener("cancel", event => event.preventDefault())
      retry.onclick = () => finish(true)
      leave.onclick = async () => {
        if (!confirm("Leave this adventure? Any progress not successfully saved will be lost.")) return
        if (game === current) player.Stop()
        else finish(false)
      }
      dialog.showModal()
      ;(conflict ? leave : retry).focus()
    })
  }

  async function ensureDurable(current, operation, error) {
    while (game === current) {
      if (error) {
        if (current.worker?.failed) throw error
        if (!await recoveryChoice(current,error) || game !== current) throw error
      }
      try {
        const result = await operation()
        if (game !== current) break
        if (current.saveBlocked) current.worker.pauseTimers(false)
        current.saveBlocked = false
        return result
      } catch (failure) { error = failure }
    }
    throw new DOMException("Adventure closed.", "AbortError")
  }

  // Start receipt I/O at input delivery, independently of the engine queue.
  // The worker receives the action only after its receipt commits. Any later
  // rejected (not committed) receipts are retried in queue order.
  function receiptFor(current, step) {
    const receipt = current.journal.append(step)
    // A later receipt may already be queued when its predecessor fails.
    // Keep fresh input out until all rejected receipts retry in FIFO order.
    receipt.catch(() => { current.retriesPending = (current.retriesPending || 0) + 1 })
    return async () => {
      try { return await receipt }
      catch (error) {
        if (game !== current) throw error
        const number = await ensureDurable(current, () => current.journal.retry(step),
          current.journal.failed ? error : undefined)
        current.retriesPending--
        return number
      }
    }
  }

  async function persist(current, steps, frontId) {
    const {writeSave} = await storage
    const recovery = {
      id: current.id, steps, location: current.baseLocation, promptMode: current.promptMode,
      driftMode: current.driftMode, stream: current.journal?.stream, through: current.through, frontId,
      completionShown: current.completionShown,
      revision: crypto.randomUUID(), heldFixes: current.heldFixes, conversation: current.conversation
    }
    // Safari can reject a file-backed Blob in IndexedDB. Read the full GWC
    // (including media) before opening the transaction, only for a new copy.
    const cartridge = current.cartridgeStored ? undefined : new Uint8Array(await current.cartridgeBlob.arrayBuffer())
    if (game !== current) return
    await writeSave(cartridge, current.base, current.name, recovery, current.owner)
    current.cartridgeStored = true
    current.owner = {id: recovery.id, stream: recovery.stream, through: recovery.through, revision: recovery.revision}
    if (game !== current) return
    $("#id-resume-action").prop("hidden", false)
    $("#id-resume-game").prop("disabled", false)
  }

  async function save(current, announce = false) {
    let staged = false
    await ensureDurable(current, async () => {
      // Prepare the engine checkpoint once. Retrying an IndexedDB failure
      // commits the same staged state rather than executing gameplay again.
      if (!staged && !current.pendingPrompt) {
        const snapshot = await current.worker.run("save")
        if (!snapshot.save) throw new Error("Foundation did not produce a save.")
        current.base = snapshot.save
        current.baseLocation = snapshot.saveLocation
        current.lastCheckpoint = Date.now()
        current.steps = []
      }
      staged = true
      await persist(current, current.steps, current.frontId)
    })
    if (announce && game === current) status("Progress saved on this device.", true)
  }

  async function refresh(current, result, checkpoint, step, number) {
    let snapshot = await current.worker.run("catalog")
    if (game !== current) return
    const allEvents = [...result.events, ...snapshot.events]
    const recordStep = (snapshot.pendingPrompt || current.heldFixes) && step && (checkpoint || allEvents.length || step.action === "gps")
    if (recordStep) {
      current.steps.push({...step, prompts: promptEvents({events: allEvents})})
    }
    if (current.heldFixes && !snapshot.pendingPrompt) {
      // Foundation is ready for locations again. Replay the whole walk in
      // order before publishing its prompts or checkpointing the result.
      for (const fix of current.heldFixes) {
        const moved = await runStep(current.worker, fix)
        snapshot = await current.worker.run("catalog")
        if (game !== current) return
        const emitted = [...moved.events, ...snapshot.events]
        current.steps.push({...fix, prompts: promptEvents({events: emitted})})
        allEvents.push(...emitted)
      }
      current.heldFixes = undefined
      current.dirty = true
    }
    const requested = allEvents.find(event => event.kind === "saveRequested")
    if (requested?.close) current.closeAfterSave = true
    current.pendingPrompt = snapshot.pendingPrompt
    current.frontId = snapshot.promptId
    // A completed flag can precede the author's last question or story page.
    // Save the one-time display decision with this playthrough.
    const celebrate = snapshot.complete && !current.pendingPrompt && !current.completionShown
    if (celebrate) {
      current.completionShown = true
      current.dirty = true
    }
    if (number) current.through = number
    current.dirty ||= Boolean(recordStep || checkpoint || requested) || (!snapshot.pendingPrompt && Date.now() - current.lastCheckpoint >= 30000)
    if (current.dirty) {
      await save(current, Boolean(requested) || current.closeAfterSave)
      current.dirty = false
    }
    if (game !== current) return
    controls(current)
    display(current, snapshot)
    current.recorder?.observe(allEvents,snapshot,step)
    events({events: allEvents})
    if (current.pendingPrompt && current.completionShown) gui.HideCompletion()
    showPrompt(current, snapshot)
    if (celebrate) gui.ShowCompletion()
    if (current.closeAfterSave && !current.pendingPrompt && !current.dirty) player.Stop()
  }

  async function restore(current, record) {
    const restoreBase = () => current.worker.run("restore", Uint8Array.from(atob(record.game), c => c.charCodeAt(0)),
      ...(record.location || locationArgs()))
    let result = record.game ? await restoreBase() : undefined
    // An OnRestore prompt can look exactly like the saved one. It has no
    // demonstrated link to a tap that was awaiting the original worker.
    if (result?.pendingPrompt) current.invalidFront = true
    current.heldFixes = record.heldFixes
    // An opening dialog defers Foundation's zone evaluation. Sending an
    // outstanding GPS-only walk now would collapse it to the last position.
    if (result?.pendingPrompt && current.promptMode === "queue" && current.driftMode !== "hybrid" &&
        current.steps.every(s => s.action === "gps") &&
        (current.steps.length || record.pending?.some(r => r.step.action === "gps"))) {
      current.heldFixes = [...current.steps.map(({location}) => ({action:"gps",location})), ...(current.heldFixes || [])]
      current.steps = []
      return result
    }
    let state = result
    try {
      if (!record.promptMode && result && promptEvents(result).length > 1 && current.steps.length)
        throw new Error("Ambiguous legacy prompts")
      for (const step of current.steps) {
        if (step.action === "button" || step.action === "answer") {
          const kind = step.action === "button" ? "message" : "input"
          if (state?.prompt?.kind !== kind || (step.expectedPrompt &&
              JSON.stringify(step.expectedPrompt) !== JSON.stringify(state.prompt))) throw new Error("Prompt changed")
        }
        const previous = state
        result = await runStep(current.worker, step, state?.promptId)
        if (result.replyAccepted === false) throw new Error("Stale reply")
        state = await current.worker.run("catalog")
        const prompts = [...promptEvents(result), ...promptEvents(state)]
        if (JSON.stringify(prompts) !== JSON.stringify(step.prompts)) throw new Error("Prompt changed")
        // Older journals had separate message and input queues and untagged replies.
        const retainedPrompt = previous?.pendingPrompt && result.replyAccepted !== true
        if (!record.promptMode && (prompts.length > 1 || (retainedPrompt && prompts.length)))
          throw new Error("Ambiguous legacy prompts")
      }
      return current.steps.length ? {...state, events: []} : result
    } catch (error) {
      if (!current.steps.length) throw error
      await loadEngine(current)
      const first = current.steps[0]
      current.steps = []
      current.dirty = true
      current.restarted = true
      status("Picked up from your last save point.", true)
      if (record.game) return restoreBase()
      current.steps.push(first)
      const restarted = await runStep(current.worker, first)
      current.steps[0] = {...first, prompts: promptEvents(restarted)}
      return restarted
    }
  }

  async function recoverPending(current, record, restored) {
    if (current.restarted) current.owner.keepPending = true
    if (!record.pending?.length || current.restarted) return restored
    let state = await current.worker.run("catalog")
    const original = current.invalidFront ? null : state.promptId
    const recoveredEvents = [...restored.events, ...state.events]
    let expectedNumber = (record.through ?? 0) + 1
    for (const {number, step} of record.pending) {
      if (number !== expectedNumber++ || step.action === "barrier") {
        current.owner.keepPending = true
        status("An interrupted action needs to be repeated.")
        break
      }
      const reply = step.action === "button" || step.action === "answer"
      if (reply) {
        if (!original || !record.frontId || step.frontId !== record.frontId ||
            state.promptId !== original || JSON.stringify(step.expectedPrompt) !== JSON.stringify(state.prompt)) {
          current.owner.keepPending = true
          status("The question changed. Check the current prompt.")
          continue
        }
      } else if (step.action !== "gps") {
        current.owner.keepPending = true
        break
      } else if (current.heldFixes) {
        current.heldFixes.push(step)
        continue
      }
      const result = await runStep(current.worker, step, state.promptId)
      state = await current.worker.run("catalog")
      const events = [...result.events, ...state.events]
      recoveredEvents.push(...events)
      if (result.replyAccepted === false) {
        current.owner.keepPending = true
        continue
      }
      const {frontId, ...accepted} = step
      current.steps.push({...accepted, prompts: promptEvents({events})})
    }
    current.dirty = true
    return {...state, events: recoveredEvents}
  }

  player.isPlaying = () => Boolean(game?.playing)

  player.Start = function() {
    reset()
    const cartridge = reader.getReader()
    const meta = cartridge.getCartMetaData()
    clearCover()
    document.body.dataset.welcome = "selected"
    document.getElementById("id-main").inert = true
    mapStatus.append(offlineStatus)
    if (meta.media > 0) cartridge.getMediaData(meta.media, url => {
      if (url && reader.getReader() === cartridge && document.body.dataset.welcome === "selected")
        cover.src = url
    })
    gps.cartridgeOpened(meta.location)
    const fix = gps.getPlayerLocation()
    if (Number.isFinite(fix.accuracy)) map.Start(fix)
    else if (meta.location) map.Start(meta.location)
    gui.once("evt-gui-splash-ready", el => window.skins.openMenu(reader,player,storage,el))
    gui.ShowSplashScreen(cartridge)
    player.trigger("evt-emu-started")
  }

  player.Stop = function() {
    reset()
    player.trigger("evt-emu-stopped")
  }

  player.Play = async function(record) {
    const cartridge = reader.getReader()
    if (!cartridge || game) return
    if (!cartridge.getEngineBytes) {
      gui.ShowStartupError("Choose a compiled Wherigo cartridge (.gwc).")
      return
    }
    let restart
    if (!record) {
      try {
        const prior = await (await storage).readSave()
        if (game || reader.getReader() !== cartridge) return
        if (prior) {
          if (!confirm("Start over and replace your saved adventure on this device?")) return
          restart = {id:prior.id, revision:prior.revision, stream:prior.stream, through:prior.through,
            pendingCount:prior.pending.length, restart:true}
        }
      } catch { return status("Cannot check your existing progress. Check browser storage and try again.") }
    }
    status("")
    // Remote handles may carry signed query strings or have no file extension.
    // Resume needs a GWC filename, never the download address.
    const name = reader.isRemote() ? "linked-cartridge.gwc" : cartridge.getFileName()
    const current = {engineBytes: cartridge.getEngineBytes(), cartridgeBlob: cartridge.getCartridgeBlob(), name, tail: Promise.resolve(), zoneIds: new Map(), dirty: false, through: 0}
    current.completionShown = record?.completionShown === true
    current.cartridgeStored = Boolean(record?.id && record.cartridgeStored)
    // Only the local lab offers alternatives. Resumes use the saved modes below.
    const selection = $("#id-prompt-mode").val() || "hybrid"
    current.promptMode = record ? record.promptMode || "queue" : selection === "replace" ? "replace" : "queue"
    current.driftMode = (record ? record.driftMode === "notices" : selection === "notices") ? "notices" : ""
    Object.assign(current, {id: record?.id || crypto.randomUUID(), lastCheckpoint: Date.now(), base: record?.game, baseLocation: record?.location, steps: record?.steps || []})
    current.owner = restart
    game = current
    gui.SetStarting("Loading player engine...")
    player.trigger("evt-emu-starting")
    try {
      gps.Start()
      const {openWorkerEngine} = await session
      if (game !== current) return
      current.worker = openWorkerEngine()
      const automaticMode = record ? record.driftMode : selection
      if (automaticMode === "hybrid") {
        current.driftMode = "hybrid"
        // Before v2 the start step had no text. Replay those decisions exactly,
        // including any outstanding receipts, before switching to live GPS.
        const first = current.steps[0]
        if (first?.action === "start" && !first.text)
          current.steps[0] = {...first, text:"replay-intro-v1"}
      } else if (["navigation","progress","pages","quizzes"].includes(automaticMode)) {
        const lab = await authorLab
        if (!lab) throw Error("Open the author lab to resume this automatic test walk.")
        current.driftMode = automaticMode
        current.recorder = lab.testNotes()
      } else if (record?.conversation) {
        const lab = await authorLab
        if (!lab) throw Error("Open the author lab to resume this test walk.")
        current.conversation = await lab.validate(record.conversation,current.cartridgeBlob,current.engineBytes)
        current.recorder = lab.testNotes()
      } else if (!record && (selection === "record" || selection === "profile")) {
        const lab = await authorLab
        const settings = await lab.prepare(selection,current.cartridgeBlob,current.engineBytes)
        Object.assign(current,settings)
      }
      if (game !== current) return
      await current.worker.run("boot")
      if (game !== current) return
      gui.SetStarting("Opening cartridge...")
      await loadEngine(current)
      if (game !== current) return
      const opening = {action: "start", location: locationArgs(), openingFix: true}
      if (current.driftMode === "hybrid") opening.text = "live"
      let result = record ? await restore(current, record) : await runStep(current.worker, opening)
      if (game !== current) return
      if (record) {
        // Saves made before the celebration feature already showed a plain
        // notice. Check before replaying any interrupted final tap.
        if (record.completionShown === undefined && result.complete) current.completionShown = true
        current.owner = {id:record.id, stream:record.stream, through:record.through,
          revision:record.revision, pendingCount:record.pending?.length || 0}
        result = await recoverPending(current,record,result)
        // An interrupted drag can be newer than the checkpoint. Follow only
        // fixes accepted during replay, before live GPS delivery is enabled.
        if (game === current && gps.isOverride()) {
          const location = current.heldFixes?.at(-1)?.location ||
            [...current.steps].reverse().find(step => step.location)?.location || current.baseLocation
          if (location) gps.movePin({lat:location[0], lng:location[1]}, true)
        }
        if (result.reading?.opening) {
          const release = {action:"snapshot", text:"release"}
          const drained = await runStep(current.worker, release)
          current.steps.push({...release, prompts:promptEvents(drained)})
          result = {...drained, events:[...result.events, ...drained.events]}
        }
      }
      const {openInputJournal} = await storage
      if (game !== current) return
      const steps = record ? current.steps : [{...opening, prompts:promptEvents(result)}]
      await ensureDurable(current, async () => {
        if (!current.journal) current.journal = await openInputJournal()
        if (game !== current) return current.journal.close()
        await persist(current,steps,result.promptId)
      })
      if (game !== current) return
      current.playing = true
      delete document.body.dataset.welcome
      document.getElementById("id-main").inert = false
      clearCover()
      gps.SetPlaying(true)
      gui.HideSplashScreen()
      player.trigger("evt-emu-cartridge-playing")
      await queue(current, () => refresh(current, result, !record?.id, record ? undefined : opening))
      if (game !== current) return
      current.timer = setInterval(() => {
        if (current.polling || game !== current || saveBlocked(current)) return
        current.polling = true
        queue(current, async () => {
          if (saveBlocked(current)) return
          const step = {action: "snapshot"}
          const tick = await runStep(current.worker, step)
          await refresh(current, tick, tick.events.some(event => event.kind !== "error"), step)
        }).catch(() => {}).finally(() => {current.polling = false})
      }, 500)
    } catch (error) {
      if (game === current) {
        player.Start()
        gui.ShowStartupError(error.message)
      }
    } finally {
      if (!game || game === current) gui.SetStarting(false)
    }
  }

  player.Create = function(container) {
    gui.Create(container, (action, text, promptId) => {
      const current = game
      if (!current?.playing || saveBlocked(current)) return Promise.resolve()
      if (promptId && promptId !== current.promptId) return Promise.resolve()
      const step = {action, text}
      if (action === "button" && String(text) === "1" && Date.now() < current.readUntil)
        step.text = "reading-ok"
      if (promptId) step.expectedPrompt = current.prompt
      const receipt = receiptFor(current,promptId ? {...step, frontId:promptId} : {action:"barrier"})
      return queue(current, async () => {
        const number = await receipt()
        if (game !== current) return
        if (promptId && promptId !== current.promptId) {
          if (number) current.through = number
          return
        }
        const result = await runStep(current.worker, step, promptId)
        await refresh(current, result, true, result.replyAccepted === false ? {action: "snapshot"} : step, number)
      })
    })
    if (authorLab) {
      player.listenTo(gui,"evt-gui-splash-ready",root=>authorLab.then(lab=>lab?.setup(root)))
      player.listenTo(gui,"evt-gui-message-ready",(root,id)=>{
        if (game && game.promptId === id) game.recorder?.offer(root,id,game.prompt)
      })
    }
    player.listenTo(gui, "evt-gui-play", () => player.Play())
    player.listenTo(gui, "evt-gui-cancel-start", () => player.Stop())
    player.listenTo(gps, "evt-gps-set-player-location", fix => {
      const current = game
      if (!current?.playing || saveBlocked(current)) return
      // Capture at receipt. A later fix can arrive after a button tap while
      // the worker is still finishing the previous save or catalog update.
      const location = locationArgs(fix)
      if (location[2] <= 0) return
      const step = {action: "gps", location}
      const receipt = receiptFor(current,step)
      queue(current, async () => {
        const number = await receipt()
        if (game !== current) return
        if (current.heldFixes) {
          current.heldFixes.push(step)
          if (number) current.through = number
          await ensureDurable(current, () => persist(current,current.steps,current.frontId))
          return
        }
        const result = await runStep(current.worker, step)
        await refresh(current, result, result.events.some(event => event.kind === "zone" || event.kind === "message" || event.kind === "input"), step, number)
      }).catch(() => {})
    })
  }

  async function resume(record) {
    // Older linked saves used the entire URL as their name.
    const name = record.name && !/^https?:\/\//i.test(record.name) ? record.name : "saved-cartridge.gwc"
    const file = new File([record.cartridge], name)
    await new Promise((resolve, reject) => {
      reader.read(file, () => {}, () => {}, message => reject(new Error(message)), resolve)
    })
    await player.Play(record)
  }

  player.SetupSaves = function() {
    document.querySelector(".welcome-footer").prepend(offlineStatus)
    const resumeButtons = $("#id-start-resume, #id-resume-game")
    let saved = false
    function offerResume(available) {
      saved = available
      $("#id-resume-action").prop("hidden", !available)
      resumeButtons.prop("disabled", !available)
      renderWelcome()
    }
    function renderWelcome() {
      if (!document.getElementById("id-start").hidden) {
        // A website download and the saved-game lookup can finish in either order.
        // Only read the old poster when we're actually offering the saved game.
        const available = saved && !document.body.hasAttribute("data-opening")
        $("#id-start-resume").prop("hidden", !available)
        $("#id-start-choose span").text(available ? "Load another cartridge" : "Choose file")
        document.body.dataset.welcome = available ? "saved" : "first"
        $("#welcome-saved").prop("hidden", !available)
        $("#id-start-title").text(available ? "Saved adventure" : "Play a cartridge")
        clearCover()
        // A missing image must never prevent Resume.
        if (available) showSavedCover().catch(error => console.warn("Cover unavailable", error))
      }
    }
    player.listenTo(reader, "evt-gwx-reading", () => {
      document.body.setAttribute("data-opening", "")
      renderWelcome()
    })
    player.listenTo(reader, "evt-gwx-loaded", () => document.body.removeAttribute("data-opening"))
    player.listenTo(reader, "evt-gwx-read-error", () => {
      document.body.removeAttribute("data-opening")
      renderWelcome()
    })
    storage.then(module => module.hasSave()).then(offerResume).catch(error => status(error.message))
    $("#id-save-game").on("click", () => {
      const current = game
      if (current?.playing && !saveBlocked(current)) queue(current, () => save(current, true)).catch(() => {})
    })
    resumeButtons.on("click", async function() {
      if (game) return
      resumeButtons.prop("disabled", true)
      try {
        const record = await (await storage).readSave()
        if (!record) return offerResume(false)
        await resume(record)
      } catch (error) {
        status(error.message)
      } finally {
        resumeButtons.prop("disabled", false)
      }
    })
  }
  return player
})
