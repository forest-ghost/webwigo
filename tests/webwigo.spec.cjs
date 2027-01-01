const { test, expect } = require("@playwright/test")
const { fixture, archive, compiled } = require("./fixtures/cartridges.cjs")

async function load(page, name, buffer) {
  await page.locator("#id-tab-btn-load").click()
  await page.locator("#id-load-loc-inp").setInputFiles({
    name, buffer, mimeType: "application/octet-stream",
  })
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  await expect(page.locator("#id-tab-load-toaster")).toBeHidden()
}

function message(page) {
  return page.locator("#id-messagebox")
}

const engineSession = /\/engine\/js\/foundation-session\.mjs(?:\?.*)?$/

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", route => {
    const url = route.request().url()
    return url.startsWith(baseURL) || url.startsWith("blob:" + baseURL) ? route.continue() : route.abort()
  })
  await page.goto("/", { waitUntil: "networkidle" })
  await page.locator("#id-load-loc-inp").waitFor({ state: "attached" })
})

test("wheel and Page Down stay in the active view while toolbar links navigate", async ({ page }) => {
  await load(page, "synthetic.gwz", await archive())
  const activeView = page.locator(".fp-section.active")
  await expect(activeView).toHaveId("section-emap")

  const emulator = await page.locator("#emulator-panel").boundingBox()
  await page.mouse.move(emulator.x + 150, emulator.y + 92)
  await page.mouse.move(emulator.x + 90, emulator.y + emulator.height - 2)
  await page.mouse.wheel(0, 800)
  // The wheel event is delivered asynchronously by the browser.
  await page.waitForTimeout(150)
  await expect(activeView).toHaveId("section-emap")
  await page.locator("#id-webwigo-more-menu").focus()
  await page.keyboard.press("PageDown")
  await expect(activeView).toHaveId("section-emap")

  const scale = page.locator("#id-emap .leaflet-control-scale-line")
    .filter({ hasText: /\d+ m$/ })
  const originalScale = await scale.textContent()
  await page.locator("#id-emap").hover({ position: { x: 700, y: 400 } })
  await page.mouse.wheel(0, -120)
  await expect(scale).not.toHaveText(originalScale)
  await expect(activeView).toHaveId("section-emap")

  await expect(page.locator("#id-code pre")).toHaveCount(0)
  await expect(page.locator("#id-data img")).toHaveCount(0)
  await page.locator("#id-builder-tools").click()
  await page.locator("#id-tab-btn-code").click()
  await expect(activeView).toHaveId("section-code")
  await expect(page.locator("#id-code .token").first()).toBeVisible()
  await page.locator("#id-builder-tools").click()
  await page.locator("#id-tab-btn-data").click()
  await expect(activeView).toHaveId("section-data")
  await expect(page.locator("#id-data img").first()).toBeVisible()
  await page.locator('#menu-left a[href="#map"]').click()
  await expect(activeView).toHaveId("section-emap")
})

test("task details, inventory target, literal inputs and zone entry reach Lua", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await expect(page.getByRole("button", { name: "Simulated GPS on" })).toHaveAttribute("aria-pressed", "true")
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await expect(message(page)).toContainText("Open the task")
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(page.locator("#id-detailscreen-desc")).toHaveText("The requested task details")
  await page.locator("#id-detailscreen-ok").click()
  // The desktop window's Back is the round arrow in its title bar.
  await expect(page.locator("#id-listscreen-back")).toBeHidden()
  await page.getByRole("button", { name: "Back to the menu" }).click()

  await expect(page.locator("#id-mainscreen-items-2")).toContainText("Nothing of interest")
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen").getByRole("button", { name: "Test tool" }).click()
  await page.getByRole("button", { name: "Use the tool" }).click()
  await page.locator("#id-detailscreen-items").getByRole("button", { name: "Test token" }).click()
  await expect(message(page)).toContainText("Used the tool on the token")
  await message(page).getByRole("button", { name: "Ok" }).click()

  await page.locator("#id-getinput-value").fill('I said "hello"')
  await page.locator("#id-getinput-submit").click()
  await page.getByRole("button", { name: "Fish & chips" }).click()
  await expect(message(page)).toContainText("Choice matched")
  await message(page).getByRole("button", { name: "Ok" }).click()

  await page.evaluate(() => new Promise(resolve => {
    window.require(["lib/m_map"], map => {
      map.setPlayerLocation({ lat: 0.05, lng: 0.05 })
      resolve()
    })
  }))
  await expect(message(page)).toContainText("Entered the test zone")
})

test("startup and input keep their screens visible until Lua responds", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const source = fixture("gameplay.lua").toString().split("function cart:OnStart()")[0]
  await load(page, "gameplay.lua", Buffer.from(source +
    "function cart:OnStart() Wherigo.GetInput(input) end\nreturn cart"))
  await page.evaluate(() => {
    const post = Worker.prototype.postMessage
    let pendingAction
    Worker.prototype.postMessage = function(message, ...rest) {
      const action = message.args?.[0]
      if (action === "start" || action === "answer") pendingAction = action
      // The action has run, but the next prompt only arrives with its catalog.
      if (action === "catalog" && pendingAction) {
        window.heldAction = pendingAction
        pendingAction = undefined
        window.resumeCartridge = () => {
          delete window.heldAction
          post.call(this, message, ...rest)
        }
        return
      }
      return post.call(this, message, ...rest)
    }
  })
  const waiting = action => page.waitForFunction(name => window.heldAction === name, action)
  const resume = () => page.evaluate(() => window.resumeCartridge())
  const categories = page.getByRole("navigation", { name: "Cartridge categories" })
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await waiting("start")
  await expect(page.getByRole("button", { name: "Loading" })).toBeVisible()
  await expect(categories).toBeHidden()
  await resume()
  const input = page.locator("#id-getinput-value")
  await expect(input).toBeFocused()
  await expect(categories).toBeHidden()
  await input.fill('I said "hello"')
  await page.locator("#id-getinput-submit").click()
  await waiting("answer")
  await expect(input).toBeVisible()
  await expect(input).toHaveValue('I said "hello"')
  await expect(categories).toBeHidden()
  await resume()
  await expect(page.getByRole("button", { name: "Fish & chips" })).toBeFocused()
  await expect(categories).toBeHidden()
})

test("Env is available while the cartridge's top-level code runs", async ({ page }) => {
  await load(page, "gameplay.lua", Buffer.from(
    'local device = "device:" .. Env.DeviceID .. Env.Platform .. Env.PathSep\n' + fixture("gameplay.lua")))
  await page.locator("#id-splashscreen-play").click()
  await expect(page.locator("#id-tab-btn-playstop")).toHaveAttribute("aria-label", "Stop cartridge")
  await expect(page.locator("#id-emul .alert-danger")).toHaveCount(0)
  await expect(page.locator("#id-splashscreen")).toHaveCount(0)
})

test("a restarted countdown waits for its new deadline", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await message(page).getByRole("button", { name: "Timer" }).click()
  await expect(message(page)).toContainText("Restart countdown")
  await page.waitForTimeout(850)
  const restart = Date.now()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(message(page)).toContainText("Countdown finished")
  expect(Date.now() - restart).toBeGreaterThanOrEqual(1700)
})

test("Play can recover from an engine download failure", async ({ page }) => {
  // Fail the runtime inside the worker, after the session module has loaded.
  await page.route("**/engine/_framework/dotnet.js", route => route.fulfill({ status: 503 }), { times: 1 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const play = page.getByRole("button", { name: "Play", exact: true })
  await play.click()
  await expect(page.locator("#id-emul")).toContainText("Could not load Wherigo Engine. Try Play again.")
  await expect.poll(() => page.workers().length).toBe(0)
  await page.locator("#id-lua-notice-ok").click()
  await play.click()
  await expect(message(page)).toContainText("Choose a test")
  expect(page.workers()).toHaveLength(1)
})

test("Play waits for the first Engine import, retries a failure and reuses the successful import", async ({ page }) => {
  const requests = []
  page.on("request", request => {
    if (engineSession.test(request.url()))
      requests.push(request.url())
  })
  const earlier = await page.evaluate(() => performance.getEntriesByType("resource")
    .filter(entry => new URL(entry.name).pathname.startsWith("/engine/")).length)
  expect(earlier).toBe(0)

  let failDownload
  const pending = new Promise(resolve => { failDownload = resolve })
  await page.route(engineSession, async route => {
    await pending
    await route.fulfill({ status: 503 })
  }, { times: 1 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  expect(requests).toHaveLength(0)
  const splashButton = page.locator("#id-splashscreen-play")
  try {
    await splashButton.click()
    await expect(splashButton).toHaveText("Loading")
    await expect(splashButton).toBeDisabled()
    await expect.poll(() => requests.length).toBe(1)
  } finally {
    failDownload()
  }
  await expect(page.locator("#id-emul")).toContainText("Could not load Wherigo Engine. Try Play again.")
  await page.locator("#id-lua-notice-ok").click()
  await expect(splashButton).toHaveAccessibleName("Play")
  await expect(splashButton.locator(".fa-play")).toBeVisible()
  await splashButton.click()
  await expect(message(page)).toContainText("Choose a test")
  expect(requests).toHaveLength(2)
  expect(new URL(requests[1]).searchParams.get("retry")).toBe("1")

  await page.getByRole("button", { name: "Stop cartridge" }).click()
  await splashButton.click()
  await expect(message(page)).toContainText("Choose a test")
  expect(requests).toHaveLength(2)
})

for (const [extension, makeCartridge] of [["gwz", archive], ["gwc", compiled]]) {
  test(`local .${extension} audio plays without fetching a media file`, async ({ page }) => {
    await page.addInitScript(forceBlock => {
      const play = HTMLMediaElement.prototype.play
      // Observe the requested category at playback, including the autoplay retry.
      Object.defineProperty(navigator, "audioSession", { value: { type: "auto" } })
      window.fixtureAudio = { source: null, blocked: false, ended: false, sessions: [] }
      HTMLMediaElement.prototype.play = function() {
        window.fixtureAudio.sessions.push(navigator.audioSession.type)
        window.fixtureAudio.source = this.src
        if (forceBlock) {
          forceBlock = false
          window.fixtureAudio.blocked = true
          return Promise.reject(new DOMException("Test autoplay block", "NotAllowedError"))
        }
        this.addEventListener("ended", () => { window.fixtureAudio.ended = true }, { once: true })
        return play.call(this).catch(error => {
          window.fixtureAudio.blocked = error.name === "NotAllowedError"
          throw error
        })
      }
    }, extension === "gwc")
    await page.reload({ waitUntil: "networkidle" })
    await page.locator("#id-load-loc-inp").waitFor({ state: "attached" })
    const requested = []
    page.on("request", request => requested.push(request.url()))

    await load(page, `synthetic.${extension}`, await makeCartridge())
    if (extension === "gwc") {
      await expect(page.locator("#id-splashscreen")).toContainText("Départ près du test")
      await page.locator("#id-builder-tools").click()
      await page.locator("#id-tab-btn-info").click()
      const info = page.locator("#id-tab-info-toaster")
      await expect(info).toContainText("3 (1 Lua, 0 images, 1 sounds, 1 others)")
      await page.locator("#id-builder-tools").click()
      await expect(info).toBeHidden()
      await page.locator("#id-builder-tools").click()
    }
    await page.getByRole("button", { name: "Play", exact: true }).click()
    await expect(message(page)).toContainText("Audio requested")
    await page.waitForFunction(() => window.fixtureAudio.ended || window.fixtureAudio.blocked)
    if (await page.evaluate(() => window.fixtureAudio.blocked)) {
      const speaker = page.locator("#id-webwigo-audio-toggle")
      await expect(speaker).toHaveAttribute("title", "Enable cartridge sound")
      await expect(speaker).toHaveAttribute("aria-pressed", "false")
      await page.getByRole("button", { name: "Settings", exact: true }).click()
      await speaker.click()
      await expect(speaker).toHaveAttribute("aria-pressed", "true")
    }
    await page.waitForFunction(() => window.fixtureAudio.ended)
    const sessions = await page.evaluate(() => window.fixtureAudio.sessions)
    expect(new Set(sessions)).toEqual(new Set(["ambient"]))
    expect(await page.evaluate(() => window.fixtureAudio.source)).toMatch(/^blob:/)
    expect(requested.some(url => /beep\.wav|synthetic\.(gwz|gwc)/.test(url))).toBe(false)
  })
}

test("speaker toggles cartridge audio and keeps the setting after Stop and Reload", async ({ page }) => {
  await page.evaluate(() => {
    const play = HTMLMediaElement.prototype.play
    HTMLMediaElement.prototype.play = function() {
      window.fixtureAudio = this
      return play.call(this)
    }
  })

  const speaker = page.locator("#id-webwigo-audio-toggle")
  const more = page.getByRole("button", { name: "Settings", exact: true })
  await expect(speaker).toHaveAttribute("aria-pressed", "true")
  await more.click()
  await expect(speaker.getByText("On", { exact: true })).toBeVisible()
  await speaker.click()
  await expect(speaker.locator("i")).toHaveClass(/fa-volume-off/)
  await expect(speaker).toHaveAttribute("aria-pressed", "false")
  await expect(speaker.getByText("Off", { exact: true })).toBeVisible()
  await more.click()

  await load(page, "synthetic.gwz", await archive())
  const play = page.getByRole("button", { name: "Play", exact: true })
  await play.click()
  await expect(message(page)).toContainText("Audio requested")
  await page.waitForFunction(() => window.fixtureAudio?.muted === true)
  await more.click()
  await speaker.click()
  await expect(speaker.locator("i")).toHaveClass(/fa-volume-up/)
  await expect(speaker).toHaveAttribute("aria-pressed", "true")
  await page.waitForFunction(() => window.fixtureAudio?.muted === false)

  await speaker.click()
  await more.click()
  await page.getByRole("button", { name: "Stop cartridge" }).click()
  await page.locator("#id-builder-tools").click()
  await page.getByRole("button", { name: "Reload file" }).click()
  await play.click()
  await expect(message(page)).toContainText("Audio requested")
  await expect(speaker).toHaveAttribute("aria-pressed", "false")
  await page.waitForFunction(() => window.fixtureAudio?.muted === true)
})


test.describe("touch navigation", () => {
  test.use({ hasTouch: true })

  test("one tap switches from the mobile menu to Load file", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    const menu = page.getByRole("button", { name: "Menu", exact: true })
    const loadButton = page.getByRole("button", { name: "Load file", exact: true })
    const loadPanel = page.locator("#id-tab-load-toaster")
    await menu.tap()
    await expect(menu).toHaveAttribute("aria-expanded", "true")

    // The welcome card already has the one Choose file button, so Load goes
    // straight to the file chooser instead of opening a second panel.
    const target = await loadButton.boundingBox()
    const chooser = page.waitForEvent("filechooser")
    await page.touchscreen.tap(target.x + target.width / 2, target.y + target.height / 2)
    await chooser
    await expect(menu).toHaveAttribute("aria-expanded", "false")
    await expect(loadPanel).toBeHidden()
    await menu.tap()
    await page.touchscreen.tap(12, 530)
    await expect(menu).toHaveAttribute("aria-expanded", "false")
    await expect(loadPanel).toBeHidden()
  })

  test("the mobile toolbar keeps Reload available while a local cartridge is playing", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 568 })
    await load(page, "gameplay.lua", fixture("gameplay.lua"))
    const reload = page.getByRole("button", { name: "Reload cartridge", exact: true })
    const play = page.locator("#id-splashscreen-play")
    await expect(reload).toBeEnabled()
    await play.tap()
    await expect(message(page)).toContainText("Choose a test")
    await expect(reload).toBeInViewport({ ratio: 1 })
    const target = await reload.boundingBox()
    expect(target.width).toBeGreaterThanOrEqual(44)
    expect(target.height).toBeGreaterThanOrEqual(44)

    const tip = page.locator('[role="tooltip"]:not(.player-tip)')
    await page.mouse.move(4, 160)
    await expect(tip).toBeHidden()
    await reload.hover()
    await expect(tip).toHaveText("Reloads the cartridge file and resets your progress.")
    await expect(tip).toBeInViewport({ ratio: 1 })
    await page.keyboard.press("Escape")
    await expect(tip).toBeHidden()
    await expect(message(page)).toBeVisible()

    const touch = { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0 }
    let dialogs = 0
    const countDialog = async dialog => { dialogs++; await dialog.dismiss() }
    page.on("dialog", countDialog)
    await reload.dispatchEvent("pointerdown", touch)
    await expect(tip).toBeVisible()
    await reload.dispatchEvent("pointerup", touch)
    await reload.dispatchEvent("click", { detail: 1 })
    await expect(tip).toBeVisible()
    await expect(message(page)).toContainText("Choose a test")
    expect(dialogs).toBe(0)
    page.off("dialog", countDialog)

    const cancel = page.waitForEvent("dialog").then(async dialog => {
      expect(dialog.message()).toContain("discard the current progress")
      await dialog.dismiss()
    })
    await Promise.all([cancel, reload.tap()])
    await expect(message(page)).toContainText("Choose a test")

    const accept = page.waitForEvent("dialog").then(dialog => dialog.accept())
    await Promise.all([accept, reload.tap()])
    await expect(play).toBeVisible()
    await expect(reload).toBeInViewport({ ratio: 1 })
  })

  test("a narrow screen keeps Play and a keyboard prompt usable", async ({ page }) => {
    const source = Buffer.from([
      'local Wherigo = require "Wherigo"',
      'local cart = Wherigo.ZCartridge()',
      'cart.Name = "Mobile layout fixture"',
      'cart.Description = "' + "A long synthetic description for the emulator panel. ".repeat(32) + '"',
      'local prompt = Wherigo.ZInput(cart)',
      'prompt.Text = "Enter the test word"',
      'prompt.InputType = "Text"',
      'function prompt:OnGetInput(answer) Wherigo.MessageBox{Text = "Received: " .. answer} end',
      'function cart:OnStart() Wherigo.GetInput(prompt) end',
      'return cart',
    ].join("\n"))
    await load(page, "mobile.lua", source)
    await page.setViewportSize({ width: 320, height: 568 })

    const splashPlay = page.locator("#id-splashscreen-play")
    await page.setViewportSize({ width: 320, height: 360 })
    await expect(splashPlay).toBeInViewport({ ratio: 1 })
    await expect(page.locator("#id-emul")).toHaveCSS("overflow-y", "hidden")
    const description = page.locator("#id-splashscreen-description")
    expect(await description.evaluate(element => element.scrollHeight > element.clientHeight)).toBe(true)
    await page.setViewportSize({ width: 320, height: 568 })
    const more = page.getByRole("button", { name: "Menu", exact: true })
    await expect(more).toBeInViewport({ ratio: 0.99 })
    await more.tap()
    const groups = more.locator("~ ul summary")
    await expect(groups).toHaveText(["Tools", "Settings"])
    await expect(page.getByRole("button", { name: "Cartridge info" })).toBeVisible()
    await expect(page.getByRole("button", { name: "Reload file" })).toBeHidden()
    await expect(page.getByRole("button", { name: "Reload cartridge", exact: true })).toBeVisible()
    await groups.filter({ hasText: "Settings" }).tap()
    await expect(page.getByRole("button", { name: "Cartridge sound" })).toBeInViewport({ ratio: 1 })
    const classic = page.getByRole("link", { name: "Classic WebWigo" })
    await expect(classic).toHaveAttribute("href", "classic/index.html")
    await expect(classic).toHaveAttribute("target", "_blank")
    const about = page.getByRole("link", { name: "About", exact: true })
    await expect(about).toHaveCSS("font-size", "16px")
    await expect(page.locator("#id-latitude")).toHaveCSS("font-size", "13px")
    await about.tap()
    const aboutDialog = page.getByRole("dialog", { name: "About WebWigo" })
    await expect(aboutDialog).toBeVisible()
    await expect(aboutDialog.getByRole("heading")).toHaveCSS("font-size", "17px")
    await page.getByRole("button", { name: "Close", exact: true }).tap()
    await expect(more).toBeFocused()
    const tools = more
    await tools.tap()
    await expect(page.locator("#id-tab-gpsr-toaster")).toBeHidden()
    const info = page.getByRole("button", { name: "Cartridge info" })
    await expect(info).toBeInViewport({ ratio: 1 })
    const toolsWidth = (await info.boundingBox()).width
    await groups.filter({ hasText: "Settings" }).tap()
    const zones = page.getByRole("button", { name: "Show hidden zones" })
    await expect(zones).toBeInViewport({ ratio: 1 })
    expect((await zones.boundingBox()).width).toEqual(toolsWidth)
    await expect(info).toBeHidden()
    expect(await zones.evaluate(button => {
      const bounds = button.getBoundingClientRect()
      return button.contains(document.elementFromPoint(bounds.left + 20, bounds.top + bounds.height / 2))
    })).toBe(true)
    await tools.tap()
    await expect(tools).toHaveAttribute("aria-expanded", "false")
    await expect(page.locator("#id-tab-gpsr-toaster")).toBeVisible()
    await splashPlay.tap()

    const input = page.getByRole("textbox", { name: "Answer" })
    await expect(input).toBeFocused()
    await input.fill("trail")
    await input.press("Enter")
    await expect(message(page)).toContainText("Received: trail")
    await expect(message(page).getByRole("button")).toBeFocused()
  })
})

test("the Stop button recovers from a cartridge stuck during startup", async ({ page }) => {
  const source = Buffer.from([
    'local Wherigo = require "Wherigo"',
    'local cart = Wherigo.ZCartridge()',
    'cart.Name = "Slow fixture"',
    'function cart:OnStart()',
    '  while true do end',
    'end',
    'return cart',
  ].join("\n"))
  await load(page, "slow.lua", source)
  // Lua prints are returned with the result, which never arrives for this loop.
  // Observe Start reaching the worker before its message handler blocks.
  await page.route("**/engine/js/foundation-worker.mjs", async route => {
    const response = await route.fetch()
    const observe = 'self.addEventListener("message", ({data}) => { if (data.args[0] === "start") console.log("Starting fixture loop") })'
    await route.fulfill({ response, body: observe + "\n" + await response.text() })
  }, { times: 1 })
  const loopEntered = page.waitForEvent("console", entry => entry.text() === "Starting fixture loop")
  await page.locator("#id-splashscreen-play").click()
  await loopEntered
  const closed = page.workers()[0].waitForEvent("close")
  await page.getByRole("button", { name: "Stop cartridge" }).click()
  await closed
  await expect(page.locator("#id-splashscreen-play")).toBeEnabled()
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
})

test("hidden zones disappear and can be shown explicitly by a builder", async ({ page }) => {
  const source = fixture("gameplay.lua").toString().replace(
    /function cart:OnStart\(\)\r?\n/, 'function cart:OnStart()\n  zone.Visible = false\n')
  await load(page, "zones.lua", Buffer.from(source))
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  await expect(page.locator("#id-emap path[stroke='#1a6ee0']")).toHaveCount(0)
  await page.getByRole("button", { name: "Settings" }).click()
  const hiddenZones = page.getByRole("button", { name: "Show hidden zones" })
  await expect(hiddenZones.getByText("Off", { exact: true })).toBeVisible()
  await hiddenZones.click()
  await expect(hiddenZones.getByText("On", { exact: true })).toBeVisible()
  await expect(page.locator("#id-emap path[stroke='red']")).toHaveCount(1)
  await hiddenZones.click()
  await expect(hiddenZones.getByText("Off", { exact: true })).toBeVisible()
  await expect(page.locator("#id-emap path[stroke='red']")).toHaveCount(0)
})

test("small zones get pins that group when close and come apart when the badge is tapped", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const insert = zones => page.evaluate(zones => new Promise(resolve => {
    require(["lib/m_map"], model => {
      zones.forEach(zone => model.trigger("evt-map-insert-zone", zone))
      resolve()
    })
  }), zones)
  const square = (lat, lng) => [[lat, lng], [lat + 0.00006, lng], [lat + 0.00006, lng + 0.00006], [lat, lng + 0.00006]]
  await insert([
    { idx: 801, name: "North stone", visible: true, points: square(0.0600, 0.0400), center: { lat: 0.06003, lng: 0.04003 } },
    { idx: 802, name: "South stone", visible: true, points: square(0.0598, 0.0400) },
  ])
  const badge = page.locator(".leaflet-marker-icon.zone-group")
  await page.getByRole("button", { name: "Fit zones on map" }).click()
  await expect(badge.filter({ hasText: "2" })).toHaveAttribute("aria-label", "2 zones: North stone, South stone")
  await badge.filter({ hasText: "2" }).click()
  await expect(badge).toHaveCount(0)
  await expect(page.locator(".zone-pin[aria-label='North stone']")).toHaveCount(1)
  await expect(page.locator(".zone-pin[aria-label='South stone']")).toHaveCount(1)
  await page.locator(".zone-pin[aria-label='South stone'] .zone-name").click()
  await expect(page.locator(".leaflet-popup-content")).toHaveText("South stone")
})

test("ordinary query parameters leave the player ready and a private basemap stays off", async ({ page }) => {
  await page.goto("/?utm_source=fixture")
  await expect(page.getByRole("button", { name: "Load cartridge", exact: true })).toBeEnabled()
  await expect(page.locator("#id-tab-load-toaster")).toBeHidden()
  const supportedFiles = page.getByText("Supported files: .gwc, .gwz, and .lua.")
  await expect(supportedFiles).toBeHidden()
  const loadButton = page.getByRole("button", { name: "Load cartridge", exact: true })
  await loadButton.click()
  await expect(supportedFiles).toBeVisible()
  await loadButton.click()
  await page.getByRole("button", { name: "Settings" }).click()
  const basemap = page.getByRole("button", { name: "Basemap" })
  const basemapOn = basemap.getByText("On", { exact: true })
  await expect(basemapOn).toBeVisible()
  // The state is bold and blue, as in the phone menu.
  await expect(basemapOn).toHaveCSS("font-weight", "700")
  expect(await basemapOn.evaluate(state => getComputedStyle(state).fontSize))
    .toBe(await basemap.evaluate(label => getComputedStyle(label).fontSize))
  await basemap.click()
  await expect(basemap.getByText("Off", { exact: true })).toBeVisible()
  const tiles = []
  page.on("request", request => {
    if (request.url().startsWith("https://tile.openstreetmap.org/"))
      tiles.push(request.url())
  })
  await page.reload({ waitUntil: "networkidle" })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const gps = page.locator("#id-gpsr-toggle-onoff")
  await expect(gps).toHaveAttribute("aria-pressed", "true")
  await gps.click()
  await expect(gps).toHaveAttribute("aria-pressed", "false")
  await gps.click()
  await expect(gps).toHaveAttribute("aria-pressed", "true")
  await expect(page.locator("#id-latitude")).toHaveText("N00° 03.000")
  await expect(page.getByText("Set location", { exact: true })).toHaveCount(0)
  expect(tiles).toHaveLength(0)
})

test("failed startup tells the player to reload and keeps Load unavailable", async ({ page }) => {
  await page.route("**/js/app/app1.js", route => route.abort())
  await page.reload()
  const status = page.locator("#id-player-status")
  await expect(status).toContainText("WebWigo could not start")
  await expect(page.getByRole("button", { name: "Reload page" })).toBeVisible()
  await expect(page.getByRole("button", { name: "Load cartridge", exact: true })).toBeDisabled()
})


test("tall cartridge icons and long descriptions stay inside their list rows", async ({ page }) => {
  const icon = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 100
    canvas.height = 600
    const drawing = canvas.getContext("2d")
    drawing.fillStyle = "#336699"
    drawing.fillRect(0, 0, canvas.width, canvas.height)
    return canvas.toDataURL("image/png").split(",", 2)[1]
  }), "base64")
  const source = [
    'local Wherigo = require "Wherigo"',
    'local cart = Wherigo.ZCartridge()',
    'cart.Name = "Synthetic list layout"',
    'local icon = Wherigo.ZMedia(cart)',
    'icon.Resources = {{Type = "png", Filename = "tall.png"}}',
    'local first = Wherigo.ZItem(cart)',
    'first.Name = "Tall icon"',
    'first.Icon = icon',
    'first.Description = "' + "A row description with enough text to wrap on a phone. ".repeat(12) + '"',
    'first.Visible = true',
    'local second = Wherigo.ZItem(cart)',
    'second.Name = "Next row"',
    'second.Visible = true',
    'function cart:OnStart()',
    '  first:MoveTo(Wherigo.Player)',
    '  second:MoveTo(Wherigo.Player)',
    'end',
    'return cart',
  ].join("\n")
  await page.setViewportSize({ width: 320, height: 568 })
  await load(page, "layout.gwz", await archive({ "cartridge.lua": source, "tall.png": icon }))
  await page.locator("#id-splashscreen-play").click()
  const inventory = page.getByRole("button", { name: "Inventory", exact: true })
  await expect(inventory).toBeVisible()
  await inventory.click()

  const first = page.getByRole("button", { name: /^Tall icon/ })
  const second = page.getByRole("button", { name: "Next row" })
  const image = first.locator("img")
  await expect.poll(() => image.evaluate(element => element.naturalHeight)).toBe(600)
  for (const width of [320, 1280]) {
    await page.setViewportSize({ width, height: 800 })
    await expect(first).toBeVisible()
    const [row, thumbnail, description, next] = await Promise.all([
      first.boundingBox(), image.boundingBox(), first.locator(".wig-list-description").boundingBox(), second.boundingBox(),
    ])
    expect(thumbnail.height).toBeLessThanOrEqual(40.01)
    expect(thumbnail.y + thumbnail.height).toBeLessThanOrEqual(row.y + row.height)
    expect(description.y + description.height).toBeLessThanOrEqual(row.y + row.height)
    const [upper, lower] = [row, next].sort((left, right) => left.y - right.y)
    expect(upper.y + upper.height).toBeLessThanOrEqual(lower.y)
  }
})


test("a phone opens on the whole world and zooms in close once a cartridge loads", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const zoom = () => page.evaluate(() => {
    const tiles = Array.from(document.querySelectorAll("#id-emap img.leaflet-tile"))
    return Math.max(...tiles.map(image => Number(new URL(image.src).pathname.split("/")[1])))
  })
  await expect.poll(zoom).toBe(2)
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await expect.poll(zoom).toBe(19)
})

test("the desktop debug panel follows the code that runs and stays off phones", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const panel = page.locator("#id-debug-panel")
  await expect(panel).toBeHidden()
  // The Debug panel is a tool, and it replaces the separate Lua console.
  await page.locator("#id-builder-tools").click()
  await expect(page.getByRole("button", { name: "Lua console" })).toBeHidden()
  await page.getByRole("button", { name: "Debug panel" }).click()
  await expect(panel).toBeVisible()
  await expect(panel).toContainText("Load a cartridge to see its code here.")

  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const source = fixture("gameplay.lua").toString().split("\n")
  await expect(panel.locator(".debug-source")).toContainText(source.find(line => line.trim()).trim())
  await page.locator("#id-splashscreen-play").click()
  const ran = panel.locator(".debug-log .debug-ran button").first()
  await expect(ran).toContainText(/^Ran /)
  await expect(panel.locator(".debug-where")).toContainText(/^Last ran /)
  await expect.poll(() => panel.locator(".debug-marks div").count()).toBeGreaterThan(0)

  await panel.getByLabel("Run a Lua command").fill("print(1 + nil)")
  await page.keyboard.press("Enter")
  await expect(panel.locator(".debug-log .debug-error")).toContainText("attempt to perform arithmetic")

  const box = await panel.boundingBox()
  expect(Math.round(box.y + box.height)).toBe(800)
  const emulator = await page.locator(".emulator-dialog").boundingBox()
  expect(box.x + box.width).toBeLessThanOrEqual(emulator.x)

  await page.setViewportSize({ width: 390, height: 760 })
  await expect(panel).toBeHidden()
  await page.locator("#id-builder-tools").click()
  await expect(page.getByRole("button", { name: "Debug panel" })).toBeHidden()
  await expect(page.getByRole("button", { name: "Lua console" })).toBeHidden()
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(panel).toBeVisible()
  await panel.getByRole("button", { name: "Close debug panel" }).click()
  await expect(panel).toBeHidden()
})

test("desktop Sheet floats at the same width and inset as Window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const sheet = page.locator(".emulator-dialog")
  const layout = page.locator("#id-mobile-layout")
  await page.locator("#id-webwigo-more-menu").click()
  await expect(layout).toContainText("Screen layout")
  await expect(layout).toContainText("Automatic")
  await layout.click()
  await expect(layout).toContainText("Window")
  const column = async () => {
    const { x, y, width, height } = await sheet.boundingBox()
    return [x, y, width, height].map(Math.round)
  }
  const windowBounds = [868, 60, 400, 726]
  await expect.poll(column).toEqual(windowBounds)
  await layout.click()
  await expect(layout).toContainText("Sheet")
  await page.keyboard.press("Escape")

  await expect.poll(column).toEqual(windowBounds)
  await expect(sheet).toHaveCSS("border-radius", "16px")
  await expect(sheet).not.toHaveCSS("box-shadow", /120px/)
  await page.setViewportSize({ width: 1280, height: 900 })
  await expect.poll(column).toEqual([868, 60, 400, 826])
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  // Short prompts still use only 28% of the playable height.
  await expect.poll(column).toEqual([868, 575, 400, 211])
  expect(await page.evaluate(() => !!document.elementFromPoint(1080, 550).closest("#id-emap"))).toBe(true)
  await expect(message(page).getByRole("button", { name: "Gameplay" })).toBeInViewport({ ratio: 1 })
  expect(await sheet.evaluate(panel => panel.classList.contains("ui-draggable-disabled") || !panel.classList.contains("ui-draggable"))).toBe(true)

  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(page.locator("#id-detailscreen-desc")).toHaveText("The requested task details")
  await expect.poll(column).toEqual([868, 426, 400, 360])
  await expect(sheet).toHaveCSS("border-radius", "16px")

  // The menus stay as they are on desktop.
  await expect(page.locator("#id-webwigo-more-menu")).toBeVisible()
  await expect(page.locator("#id-builder-tools")).toContainText("Tools")

  // Back to Automatic, which is the window on a wide screen, and a phone
  // still gets its own choice.
  await page.locator("#id-webwigo-more-menu").click()
  await layout.click()
  await expect(layout).toContainText("Automatic")
  await expect(page.locator("html")).toHaveAttribute("data-desktop-layout", "window")
  await page.keyboard.press("Escape")
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(page.locator("html")).toHaveAttribute("data-mobile-layout", "sheet")
  await expect(page.locator("html")).toHaveAttribute("data-desktop-layout", "window")
})

test("desktop Sheet keeps a resized Window's width through tabs, lists and expansion", async ({ page }) => {
  await load(page, "Creekside Adventure.gwz", fixture("cartridges/Creekside Adventure.gwz"))
  const panel = page.locator("#emulator-panel")
  const handle = await panel.locator(".ui-resizable-w").boundingBox()
  // Only the inner edge of the resize handle is inside the rounded panel.
  const x = handle.x + handle.width - 1
  const y = handle.y + handle.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 80, y, { steps: 10 })
  await page.mouse.up()
  const resized = await panel.boundingBox()
  expect(resized.width).toBeGreaterThan(460)
  const layout = page.locator("#id-mobile-layout")
  await layout.evaluate(button => { button.click(); button.click() })
  await expect(layout).toContainText("Sheet")
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  const tabs = panel.locator(".mobile-category-bar")
  await expect(tabs).toBeVisible()
  const bounds = async () => {
    const { x, y, width, height } = await panel.boundingBox()
    return [x + width, y + height, width].map(Math.round)
  }
  const expected = [1268, 786, resized.width]
  await expect.poll(bounds).toEqual(expected)
  expect(await tabs.boundingBox()).toEqual(await panel.boundingBox())
  await tabs.locator("button").first().click()
  await expect(page.locator("#id-listscreen")).toBeVisible()
  await expect.poll(bounds).toEqual(expected)
  const bar = await panel.locator(".ui-dialog-titlebar").boundingBox()
  await page.mouse.move(bar.x + bar.width / 2, bar.y + 15)
  await page.mouse.down()
  await page.mouse.move(bar.x + bar.width / 2, bar.y - 60, { steps: 5 })
  await page.mouse.up()
  await expect(panel).toHaveClass(/mobile-player-expanded/)
  await expect.poll(bounds).toEqual(expected)
  expect((await panel.boundingBox()).y).toBe(60)
  await layout.evaluate(button => button.click())
  await expect(layout).toContainText("Automatic")
  await expect(page.locator("#id-listscreen")).toBeVisible()
  await expect.poll(bounds).toEqual(expected)
})

test("the map starts at world zoom and the location and cartridge controls work", async ({ page }) => {
  await page.addInitScript(() => {
    window.locationRequests = 0
    navigator.geolocation.getCurrentPosition = navigator.geolocation.watchPosition = () => ++window.locationRequests
  })
  await page.reload({ waitUntil: "networkidle" })
  const map = page.locator("#id-emap")
  const tiles = map.locator("img.leaflet-tile")
  await expect.poll(() => tiles.evaluateAll(images => Array.from(new Set(images.map(image => new URL(image.src).pathname.split("/")[1]))))).toEqual(["2"])
  expect(await page.evaluate(() => window.locationRequests)).toBe(0)

  await page.evaluate(() => new Promise(resolve => {
    require(["leaflet"], Leaflet => {
      const original = Leaflet.Map.prototype.setView
      Leaflet.Map.prototype.setView = function(coords, zoom, options) {
        const center = Leaflet.latLng(coords)
        window.testMapView = { lat: center.lat, lng: center.lng, zoom }
        return original.call(this, coords, zoom, options)
      }
      resolve()
    })
  }))
  const view = () => page.evaluate(() => window.testMapView)
  const marker = () => page.evaluate(() => new Promise(resolve => {
    require(["lib/m_gps"], gps => resolve(gps.getPlayerLocation()))
  }))
  await expect(page.locator("#device-gps, #id-center-device")).toHaveCount(0)

  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const start = { lat: 0.05, lng: 0.04 }
  const moved = { lat: 0.055, lng: 0.043 }
  await expect.poll(view).toEqual({ ...start, zoom: 16 })
  await page.evaluate(position => new Promise(resolve => {
    require(["lib/m_map"], map => {
      map.setPlayerLocation(position)
      resolve()
    })
  }), moved)
  await page.getByLabel("Center on player", { exact: true }).click()
  await expect.poll(view).toEqual({ ...moved, zoom: 16 })

  const overview = page.getByRole("button", { name: "Fit zones on map" })
  await overview.click()
  await expect(map.getByText("No zones are shown on the map yet.")).toBeVisible()
  await page.evaluate(() => new Promise(resolve => {
    require(["lib/m_map"], model => {
      model.trigger("evt-map-insert-zone", {idx: 10, visible: true, points: [[10,10],[11,10],[11,11]]})
      model.trigger("evt-map-insert-zone", {idx: 20, visible: true, points: [[20,20],[21,20],[21,21]]})
      resolve()
    })
  }))
  await overview.click()
  const center = await view()
  expect(center.lat).toBeGreaterThan(10)
  expect(center.lat).toBeLessThan(21)
  expect(center.zoom).toBeLessThan(16)
  expect(await marker()).toEqual(moved)
  expect(await page.evaluate(() => window.locationRequests)).toBe(0)
})

for (const attribute of ["Active", "Visible"]) {
  test(`Locations follows a zone ${attribute} change while the GPS pin is stationary`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 })
    const firstZone = fixture("gameplay.lua").toString().split("local task =")[0]
    const source = Buffer.from(firstZone + [
      'zone.DistanceRange = Wherigo.Distance(-1, "m")',
      'local nextZone = Wherigo.Zone(cart)',
      'nextZone.Name = "Next zone"',
      `nextZone.Active = ${attribute === "Visible"}`,
      `nextZone.Visible = ${attribute === "Active"}`,
      'nextZone.OriginalPoint = zone.OriginalPoint',
      'nextZone.Points = zone.Points',
      'nextZone.DistanceRange = Wherigo.Distance(-1, "m")',
      'local nearbyZone = Wherigo.Zone(cart)',
      'nearbyZone.Name = "Nearby only"',
      'nearbyZone.Active = true',
      'nearbyZone.Visible = true',
      'nearbyZone.OriginalPoint = zone.OriginalPoint',
      'nearbyZone.Points = zone.Points',
      'nearbyZone.DistanceRange = Wherigo.Distance(25, "m")',
      'local refreshLocation = Player.RefreshLocation',
      'function Player:RefreshLocation(...)',
      '  print("Evaluating zone geometry")',
      '  return refreshLocation(self, ...)',
      'end',
      'local timer = Wherigo.ZTimer(cart)',
      'timer.Type = "Countdown"',
      'timer.Duration = 6',
      'function timer:OnTick()',
      '  Wherigo.MessageBox{Text = "Continue route", Callback = function()',
      `    zone.${attribute} = false`,
      `    nextZone.${attribute} = true`,
      '  end}',
      'end',
      'function cart:OnStart() timer:Start() end',
      'return cart',
    ].join("\n"))
    await load(page, "stationary-gps.lua", source)
    await page.evaluate(() => new Promise(resolve => {
      const postMessage = Worker.prototype.postMessage
      window.gpsAccuracy = []
      Worker.prototype.postMessage = function(message, ...args) {
        if (message.args?.[0] === "gps") window.gpsAccuracy.push(message.args[4])
        return postMessage.call(this, message, ...args)
      }
      require(["lib/m_engine"], engine => {
        window.zoneEvaluations = 0
        engine.on("log", text => {
          if (text === "Evaluating zone geometry") window.zoneEvaluations++
        })
        resolve()
      })
    }))
    await page.getByRole("button", { name: "Play", exact: true }).click()
    const playerLocation = () => page.evaluate(() => new Promise(resolve => {
      require(["lib/m_gps"], gps => resolve(gps.getPlayerLocation()))
    }))
    const locations = page.getByRole("navigation", { name: "Cartridge categories" })
      .getByRole("button", { name: "Locations" })
    const list = page.locator("#id-listscreen-items")
    await locations.click()
    await expect(list).toContainText("Test zone")
    await expect(list).not.toContainText("Next zone")
    await expect(list).not.toContainText("Nearby only")
    // Read the pin once the cartridge has placed it near the first zone.
    const start = await playerLocation()

    // Change the next zone after the simulated GPS accuracy has settled.
    await expect(message(page)).toContainText("Continue route", { timeout: 9000 })
    const fixes = () => page.evaluate(() => window.gpsAccuracy)
    const evaluations = () => page.evaluate(() => window.zoneEvaluations)
    const settled = await fixes()
    expect(settled).toEqual([32, 16, 8, 4, 2])
    const beforeTransition = await evaluations()
    expect(beforeTransition).toBeGreaterThan(0)
    await message(page).getByRole("button", { name: "Ok" }).click()
    await expect(list).toContainText("Next zone")
    await expect(list).not.toContainText("Test zone")
    await expect(list).not.toContainText("Nearby only")
    expect(await playerLocation()).toEqual(start)
    if (attribute === "Visible") expect(await evaluations()).toBe(beforeTransition)
    else expect(await evaluations()).toBeGreaterThan(beforeTransition)
    expect(await fixes()).toEqual(settled)
  })
}

test("phone player enters a zone using simulated GPS", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const attribution = page.locator("#id-emap .leaflet-control-attribution")
  const attributionOffset = selector => attribution.evaluate((element, target) => {
    const credit = element.getBoundingClientRect()
    const edge = document.querySelector(target).getBoundingClientRect()
    return Math.abs(credit.bottom - (target === "#id-emap" ? edge.bottom : edge.top))
  }, selector)
  await expect.poll(() => attributionOffset("#id-emap")).toBeLessThan(2)
  const source = fixture("gameplay.lua").toString().replace(
    '  Wherigo.MessageBox{Text = "Entered the test zone"}',
    [
      '  self.Visible = false',
      '  Wherigo.MessageBox{Text = "Entered the test zone", Callback = function()',
      '    local answer = Wherigo.ZInput(cart)',
      '    answer.Text = "What did you find?"',
      '    answer.InputType = "Text"',
      '    Wherigo.GetInput(answer)',
      '  end}',
    ].join("\n")
  )
  await load(page, "gameplay.lua", Buffer.from(source))
  await expect.poll(() => attributionOffset(".emulator-dialog")).toBeLessThan(2)
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await expect(message(page)).toContainText("Choose a test")
  await expect(message(page).locator(".mobile-game-heading")).toHaveText("")
  // A message has to be answered: nothing on it leads to the map, and
  // swiping the sheet down leaves it where it is.
  await expect(page.getByRole("button", { name: "View map" })).toBeHidden()
  const grip = await page.locator(".emulator-dialog .ui-dialog-titlebar").boundingBox()
  await page.mouse.move(grip.x + 40, grip.y + 8)
  await page.mouse.down()
  await page.mouse.move(grip.x + 40, grip.y + 120, { steps: 4 })
  await page.mouse.up()
  await expect(message(page)).toBeVisible()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(page.locator("#id-detailscreen-desc")).toHaveText("The requested task details")
  await page.evaluate(() => new Promise(resolve => {
    require(["lib/m_map"], map => {
      map.setPlayerLocation({ lat: 0.05, lng: 0.05 })
      resolve()
    })
  }))
  await expect(message(page)).toContainText("Entered the test zone")
  await expect(message(page).locator(".mobile-game-heading")).toHaveText("Test zone")
  await message(page).getByRole("button", { name: "Ok" }).click()
  const input = page.locator("#id-getinput")
  await expect(input).toContainText("What did you find?")
  await expect(input.locator(".mobile-game-heading")).toHaveText("Test zone")
  await expect(page.getByRole("button", { name: "View map" })).toBeHidden()
  // Stop has its own labelled button in the phone toolbar.
  await page.getByRole("button", { name: "Menu", exact: true }).click()
  await expect(page.locator("#id-stop-cartridge")).toBeHidden()
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "Stop cartridge" }).click()
  // Play is on the start card only, not in the toolbar.
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  await expect(page.locator("#id-tab-btn-playstop")).toBeHidden()
})

test("a popup triggered by a hidden zone shows no heading", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const zoneScript = fixture("gameplay.lua").toString().split("local task =")[0]
    .replace("zone.Visible = true", "zone.Visible = false")
  await load(page, "hidden-zone.lua", Buffer.from(zoneScript + "return cart"))
  await page.getByRole("button", { name: "Play", exact: true }).click()
  await expect(page.getByRole("navigation", { name: "Cartridge categories" })).toBeVisible()
  await page.evaluate(() => new Promise(resolve => {
    require(["lib/m_map"], map => {
      map.setPlayerLocation({ lat: 0.05, lng: 0.05 })
      resolve()
    })
  }))
  await expect(message(page)).toContainText("Entered the test zone")
  await expect(message(page).locator(".mobile-game-heading")).toHaveText("")
  await expect(page.locator("#emulator-panel .mobile-title")).toHaveText("")
})

test("toolbar menus and the player sheet fit at responsive boundaries", async ({ page }) => {
  test.setTimeout(150000)
  const longName = "LongCartridgeName".repeat(7) + ".gwz"
  await load(page, longName, await archive({ "cartridge.lua": fixture("gameplay.lua"), "marker.png": fixture("../../img/webwigo-app-192.png") }))
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  const tools = page.locator("#id-builder-tools")
  const more = page.locator("#id-webwigo-more-menu")
  const sheet = page.locator(".emulator-dialog")
  // Suppress animation delays so each check measures the settled layout.
  await page.evaluate(() => { jQuery.fx.off = true; jQuery.fn.fullpage.setScrollingSpeed(0) })
  async function reachable(element) {
    await element.scrollIntoViewIfNeeded()
    await expect(element).toBeInViewport({ ratio: 0.99 })
    const problem = await element.evaluate(el => {
      const r = el.getBoundingClientRect()
      const atCenter = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      if (!el.contains(atCenter) && !(el.disabled && el.parentElement === atCenter)) return "covered by " + atCenter?.outerHTML.slice(0, 100)
      // jQuery UI visually hides the text of its icon-only Close button.
      return !el.classList.contains("ui-button-icon-only") && el.scrollWidth > el.clientWidth + 1 ? "horizontal clipping" : ""
    })
    expect(problem, await element.innerText()).toBe("")
  }
  for (const [width, height] of [[320, 568], [359, 640], [360, 640], [361, 640],
    [390, 844], [430, 932], [699, 900], [700, 900], [701, 900], [768, 1024],
    [844, 390], [900, 479], [900, 480], [900, 481], [1024, 768], [1440, 900]]) {
    await test.step(width + " x " + height, async () => {
      await page.setViewportSize({ width, height })
      // The page switches layout on its resize event. Wait for that before
      // asking which layout it is, or a phone's checks can be run against the
      // desktop column (seen now and then at 701 x 900, just past the boundary).
      await page.waitForFunction(([w, h]) => window.innerWidth === w && window.innerHeight === h, [width, height])
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))))
      const viewMap = sheet.getByRole("button", { name: "View map" })
      const desktop = await more.isVisible()
      // The message on screen must be answered, so no layout offers the map.
      await expect(viewMap).toBeHidden()
      const bounds = await sheet.boundingBox()
      if (desktop) {
        expect(bounds.y).toBeGreaterThanOrEqual(48)
        expect(bounds.width).toBeLessThanOrEqual(400)
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(height)
      } else {
        const header = await page.locator("#header").boundingBox()
        // The sheet follows the visible height a frame or two after a resize.
        await expect.poll(async () => Math.round((await sheet.boundingBox()).y)).toBe(Math.round(header.y + header.height))
        await expect.poll(async () => Math.round((await sheet.boundingBox()).y + (await sheet.boundingBox()).height)).toBe(height)
        await reachable(tools)
        await tools.click()
        await page.locator("summary").filter({ hasText: "Settings" }).click()
        await reachable(page.locator("#id-webwigo-audio-toggle"))
        await tools.click()
        await expect(message(page)).toBeVisible()
        expect(bounds.width).toBeCloseTo(width, 0)
      }
      const compactMenu = !(await more.isVisible())
      const menus = await more.isVisible() ? [tools, more] : [tools]
      for (const dropdown of menus) {
        await dropdown.click()
        for (const group of compactMenu ? ["Tools", "Settings"] : [null]) {
          if (group === "Settings") await page.locator("summary").filter({ hasText: group }).click()
          const entries = dropdown.locator("~ ul li > :is(button,a):visible")
          for (const entry of await entries.all()) await reachable(entry)
        }
        await dropdown.click()
      }
      await tools.click()
      await page.locator("#id-tab-btn-info").click()
      const info = page.locator("#id-tab-info-toaster")
      await expect(info).toBeVisible()
      expect(await info.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true)
      await tools.click()
      await page.locator("#id-tab-btn-info").click()
      await menus[menus.length - 1].click()
      if (compactMenu) await page.locator("summary").filter({ hasText: "Settings" }).click()
      await page.locator("#id-webwigo-about-link").click()
      const close = page.getByRole("button", { name: "Close", exact: true })
      await reachable(close)
      await close.click()
      await tools.click()
      // The Lua console is retired from the menu at every size.
      await expect(page.locator("#id-tab-btn-debug")).toBeHidden()
      await page.keyboard.press("Escape")
      await expect(page.locator("#section-emap")).toHaveClass(/active/)
      for (const section of ["code", "data"]) {
        await tools.click()
        await page.locator("#id-tab-btn-" + section).click()
        await expect(page.locator("#section-" + section)).toHaveClass(/active/)
        const back = page.getByRole("link", { name: "Back to Map", exact: true })
        await reachable(back)
        await back.click()
        await expect(page.locator("#section-emap")).toHaveClass(/active/)
      }
      await reachable(message(page).getByRole("button", { name: "Gameplay" }))
    })
  }
})

test("mobile cartridge categories stay available between lists and task details", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(page.locator(".mobile-task-state")).toHaveText("Incomplete")
  const categories = page.getByRole("navigation", { name: "Cartridge categories" })
  await categories.getByRole("button", { name: "You see" }).click()
  await expect(page.locator("#id-listscreen-items")).toContainText("Nothing of interest")
  // The tab bar wears the toolbar's gradient; the open tab is a navy pill on it.
  const toolbarGradient = await page.locator("#header").evaluate(element => getComputedStyle(element).backgroundImage)
  expect(toolbarGradient).toContain("rgb(26, 110, 224)")
  await expect(categories).toHaveCSS("background-image", toolbarGradient)
  await expect(categories.getByRole("button", { name: "You see" }).locator("i")).toHaveCSS("background-color", "rgba(6, 43, 102, 0.42)")
  await expect(page.locator("#emulator-panel .mobile-title")).toHaveText("You see")
  await expect(page.locator("#id-listscreen-back")).toBeHidden()
  expect((await categories.boundingBox()).y + (await categories.boundingBox()).height).toBeCloseTo(760, 0)
  // One handle moves the sheet: taller, then lowered to show the map.
  await expect(page.getByRole("button", { name: "View map" })).toBeHidden()
  await page.getByRole("button", { name: "Expand" }).click()
  await page.getByRole("button", { name: "Hide player" }).click()
  await expect(page.locator("#id-emul")).toBeHidden()
  await expect(page.getByRole("button", { name: "Show player" })).toBeVisible()
  await expect(categories).toBeVisible()
  await categories.getByRole("button", { name: "You see" }).click()
  await expect(page.locator("#id-listscreen-items")).toContainText("Nothing of interest")
  await expect(page.getByRole("button", { name: "Show player" })).toBeHidden()
  await categories.getByRole("button", { name: "Inventory" }).click()
  await page.locator("#id-listscreen").getByRole("button", { name: "Test tool" }).click()
  await expect(page.locator("#emulator-panel .mobile-title")).toHaveText("Test tool")
  await expect(page.locator("#id-detailscreen-ok")).toBeHidden()
  await page.getByRole("button", { name: "Back to Inventory" }).click()
  await expect(page.locator("#emulator-panel .mobile-title")).toHaveText("Inventory")
  await page.locator("#id-listscreen").getByRole("button", { name: "Test tool" }).click()
  await page.getByRole("button", { name: "Use the tool" }).click()
  await page.locator("#id-detailscreen-items").getByRole("button", { name: "Test token" }).click()
  await expect(message(page)).toContainText("Used the tool on the token")
  await expect(categories).toBeHidden()
})
test("a category list closes with its button or a swipe down, and empty lists do not stay tall", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  const categories = page.getByRole("navigation", { name: "Cartridge categories" })
  const panel = page.locator("#emulator-panel")
  const close = page.getByRole("button", { name: "Close list" })
  await expect(close).toBeHidden()

  await categories.getByRole("button", { name: "Inventory" }).click()
  await expect(page.locator("#emulator-panel .mobile-title")).toHaveAttribute("data-count", "2")
  await close.click()
  await expect(page.locator("#id-listscreen")).toHaveCount(0)
  await expect(page.locator("#id-mainscreen:not([hidden])")).toHaveCount(1)

  // The tallest size reaches the menu bar, and an empty category drops back.
  await categories.getByRole("button", { name: "Inventory" }).click()
  await page.getByRole("button", { name: "Expand" }).click()
  const toolbar = await page.locator("#header").boundingBox()
  expect((await panel.boundingBox()).y).toBeCloseTo(toolbar.y + toolbar.height, 0)
  await categories.getByRole("button", { name: "You see" }).click()
  await expect(panel).not.toHaveClass(/mobile-player-expanded/)

  // A swipe down on the title bar closes the list but keeps the player.
  const bar = await panel.locator(".ui-dialog-titlebar").boundingBox()
  await page.mouse.move(bar.x + 120, bar.y + 30)
  await page.mouse.down()
  await page.mouse.move(bar.x + 120, bar.y + 110, { steps: 4 })
  await page.mouse.up()
  await expect(page.locator("#id-listscreen")).toHaveCount(0)
  await expect(page.locator("#id-mainscreen:not([hidden])")).toHaveCount(1)
  await expect(panel).not.toHaveClass(/mobile-player-hidden/)
})

test("closing a full screen detail on a phone brings the map and sheet back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  const categories = page.getByRole("navigation", { name: "Cartridge categories" })
  const panel = page.locator("#emulator-panel")
  // Every category with something in it: open a detail, go full screen, close.
  let checked = 0
  for (const name of ["Locations", "You see", "Inventory", "Tasks"]) {
    await categories.getByRole("button", { name }).click()
    await expect(page.locator("#id-listscreen:not([hidden])")).toHaveAttribute("data-category", /./)
    const items = page.locator("#id-listscreen .wig-list-item")
    if (!(await items.count())) {
      await page.getByRole("button", { name: "Close list" }).click()
      continue
    }
    await items.first().click()
    await expect(page.locator("#id-detailscreen:not([hidden])")).toHaveCount(1)
    // A swipe up on the title bar takes the sheet to full screen.
    const bar = await panel.locator(".ui-dialog-titlebar").boundingBox()
    await page.mouse.move(bar.x + 120, bar.y + bar.height - 4)
    await page.mouse.down()
    await page.mouse.move(bar.x + 120, bar.y + 2, { steps: 4 })
    await page.mouse.up()
    await expect(panel).toHaveClass(/mobile-player-expanded/)
    // Full screen, the blue bar holds Back at the top left with the category
    // beside it, and the name sits in its own bar. Back steps from the
    // detail to its list, then from the list to the map.
    const top = page.locator("#screen-bar")
    await expect(top.locator(".screen-where")).toHaveText(name)
    await expect(page.locator("#id-toolbar-reload")).toBeHidden()
    await top.getByRole("button", { name: "Back to " + name }).click()
    await expect(page.locator("#id-listscreen:not([hidden])")).toHaveCount(1)
    await top.getByRole("button", { name: "Close list" }).click()
    await expect(page.locator("#id-mainscreen:not([hidden])")).toHaveCount(1)
    await expect(top).toBeHidden()
    // The sheet drops back so the map shows above the tabs, not a blank panel.
    await expect(panel).not.toHaveClass(/mobile-player-expanded/)
    const header = await page.locator("#header").boundingBox()
    expect((await panel.boundingBox()).y - header.y - header.height).toBeGreaterThan(200)
    checked++
  }
  expect(checked).toBeGreaterThan(1)
})
test("desktop emulator keeps the height chosen with its bottom edge", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const panel = page.locator(".emulator-dialog")
  expect(await panel.boundingBox()).toMatchObject({ width: 400 })
  async function resizeBy(delta) {
    const before = await panel.boundingBox()
    const handle = await panel.locator(".ui-resizable-s").boundingBox()
    const x = handle.x + handle.width / 2
    const y = handle.y + handle.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x, y + delta, { steps: 10 })
    await page.mouse.up()
    const after = await panel.boundingBox()
    expect(Math.abs(after.height - before.height - delta)).toBeLessThan(12)
    return after.height
  }
  // The window starts as tall as the page allows, so it is dragged shorter first.
  const height = await resizeBy(-110)
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  expect((await panel.boundingBox()).height).toBeCloseTo(height, 0)
  await resizeBy(50)
})

test("every skin keeps the window's steady height", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const panel = page.locator("#emulator-panel")
  await expect(panel).toBeVisible()
  for (let skin = 0; skin < 4; skin++) {
    await expect(page.locator(".emulator-dialog")).toHaveAttribute("data-view", "steady")
    // Every skin sits level with the map controls.
    const zoomTop = (await page.locator("#id-emap .leaflet-control-zoom").boundingBox()).y
    await expect.poll(async () => Math.round((await panel.boundingBox()).y)).toBe(Math.round(zoomTop))
    await page.evaluate(() => document.getElementById("id-emulator-look").click())
  }
  await page.evaluate(() => localStorage.removeItem("webwigo-emulator-look"))
})

test("desktop messages grow around their image and keep actions visible on short windows", async ({ page }) => {
  const imageFile = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 240
    canvas.height = 540
    return canvas.toDataURL().split(",")[1]
  }), "base64")
  const source = [
    'local Wherigo = require "Wherigo"',
    'local cart = Wherigo.ZCartridge()',
    'cart.Name = "Tall message fixture"',
    'local picture = Wherigo.ZMedia(cart)',
    'picture.Resources = {{Type = "png", Filename = "tall.png"}}',
    'function cart:OnStart()',
    '  Wherigo.MessageBox{Text = "Image and actions", Media = picture,',
    '    Buttons = {"Continue", "Skip"}}',
    'end',
    'return cart',
  ].join("\n")
  await load(page, "tall-message.gwz", await archive({ "cartridge.lua": source, "tall.png": imageFile }))
  const panel = page.locator(".emulator-dialog")
  const splashHeight = (await panel.boundingBox()).height
  await page.locator("#id-splashscreen-play").click()
  const image = message(page).locator("img")
  const body = message(page).getByRole("region", { name: "Cartridge message" })
  const skip = message(page).getByRole("button", { name: "Skip" })
  await expect.poll(() => image.evaluate(element => element.naturalHeight)).toBe(540)
  // Steady height is the default: the window stays as tall as it was for the
  // poster, the message scrolls inside it and the buttons stay in view.
  await expect.poll(async () => (await panel.boundingBox()).height).toBe(splashHeight)
  // The window floats 12px under the toolbar, level with the map controls, and 14px above the bottom edge.
  expect(Math.round(splashHeight)).toBe(800 - 48 - 12 - 14)
  await expect(skip).toBeInViewport({ ratio: 1 })
  await page.mouse.move(600, 300)
  const edge = await panel.boundingBox()
  await page.mouse.move(edge.x + 200, edge.y + edge.height - 2)
  await page.mouse.down()
  await page.mouse.move(edge.x + 200, edge.y + edge.height - 58, { steps: 4 })
  await page.mouse.up()
  await expect.poll(async () => Math.round(splashHeight - (await panel.boundingBox()).height)).toBeGreaterThan(40)


  await page.setViewportSize({ width: 1280, height: 420 })
  await expect.poll(() => body.evaluate(element => element.scrollHeight - element.clientHeight)).toBeGreaterThan(0)
  await expect(skip).toBeInViewport({ ratio: 1 })
  // The text fades out at the bottom while more of it is below, and reads
  // clearly once the reader has reached its end.
  const fade = () => body.evaluate(element => getComputedStyle(element).maskImage)
  await expect.poll(fade).toContain("linear-gradient")
  await body.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => body.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect.poll(fade).toBe("none")
  await body.evaluate(element => { element.scrollTop = 0 })
  await expect.poll(fade).toContain("linear-gradient")
  await skip.click()
  await expect(message(page)).toBeHidden()
})

test("Locations separates the category label and shows zone descriptions only in details", async ({ page }) => {
  const name = "Observation station by the northern trail entrance"
  const desc = "Look beside the old gate."
  const lua = fixture("gameplay.lua").toString().replace(/function cart:OnStart\(\)[\s\S]*?return cart/,
    "function cart:OnStart() end\nreturn cart")
  await load(page, "locations.lua", Buffer.from(lua))
  await page.locator("#id-splashscreen-play").click()
  const category = page.locator("#id-mainscreen-items-1")
  await expect(category).toBeVisible()
  await page.evaluate(([name, description]) => new Promise(resolve => {
    require(["lib/m_wig"], wig => {
      wig.trigger("evt-wig-refresh-objects", {
        zones: [{ idx: 1, name, description, distance: 25, bearing: 0, commands: [] }],
        items: [], inven: [], tasks: [],
      })
      resolve()
    })
  }), [name, desc])
  await expect(category).toContainText(name)
  // The label sits above the items and the count stays to their right.
  const label = await category.locator(".wig-cell p").first().boundingBox()
  const items = await category.locator(".wig-cell").last().boundingBox()
  const count = await category.locator(".wig-category-count").boundingBox()
  expect(label.y + label.height).toBeLessThanOrEqual(items.y + 1)
  expect(items.x + items.width).toBeLessThanOrEqual(count.x + 1)
  await category.click()
  const row = page.locator("#id-listscreen-items button").first()
  await expect(row).toContainText(name)
  await expect(row).not.toContainText(desc)
  await row.click()
  await expect(page.locator("#id-detailscreen-desc")).toContainText(desc)
})

test("hidden zone control follows the loaded cartridge format", async ({ page }) => {
  const toggle = page.locator("#id-tab-btn-hidden-zones")
  await load(page, "source.lua", fixture("gameplay.lua"))
  await page.locator("#id-webwigo-more-menu").click()
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await page.locator("#id-webwigo-more-menu").click()
  await load(page, "compiled.gwc", compiled())
  await expect(toggle).toBeDisabled()
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await load(page, "archive.gwz", await archive())
  await expect(toggle).toBeEnabled()
  await load(page, "source.lua", fixture("gameplay.lua"))
  await expect(toggle).toBeEnabled()
})

test("opening a toolbar menu dismisses the previous panel", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const loadButton = page.locator("#id-tab-btn-load")
  const loadPanel = page.locator("#id-tab-load-toaster")
  const gps = page.locator("#id-tab-gpsr-toaster")
  const tools = page.locator("#id-builder-tools")
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 })
    for (const menu of width === 390 ? [tools] : [tools, page.locator("#id-webwigo-more-menu")]) {
      await loadButton.click()
      await expect(loadPanel).toBeVisible()
      if (width === 390) await expect(gps).toBeHidden()
      else await expect(gps).toBeVisible()
      await menu.click()
      await expect(loadPanel).toBeHidden()
      await expect(menu).toHaveAttribute("aria-expanded", "true")
      await loadButton.click()
      await expect(loadPanel).toBeVisible()
      await expect(menu).toHaveAttribute("aria-expanded", "false")
      await loadButton.click()
      await expect(loadPanel).toBeHidden()
      await expect(gps).toBeVisible()
    }
    await tools.click()
    await page.locator("#id-tab-btn-info").click()
    await expect(page.locator("#id-tab-info-toaster")).toBeVisible()
    await expect(tools).toHaveAttribute("aria-expanded", "false")
    await tools.click()
    await expect(page.locator("#id-tab-info-toaster")).toBeHidden()
    await tools.click()
  }
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await expect(gps).toBeVisible()
})

test("the start card gives way to the cartridge and one tip teaches moving", async ({ page }) => {
  const card = page.locator("#id-start-card")
  const tip = page.locator(".player-tip")
  await expect(card).toBeVisible()
  await expect(page.locator("#id-start-steps, #id-start-layout")).toHaveCount(0)
  await expect(tip).toHaveCount(0)

  // A dragged file shows the drop target, and a dropped cartridge loads.
  const transfer = await page.evaluateHandle(source => {
    const data = new DataTransfer()
    data.items.add(new File([source], "gameplay.lua"))
    return data
  }, fixture("gameplay.lua").toString())
  await page.dispatchEvent("body", "dragenter", { dataTransfer: transfer })
  await expect(page.locator("#id-start-drop")).toBeVisible()
  await page.dispatchEvent("body", "drop", { dataTransfer: transfer })
  await expect(page.locator("#id-start-drop")).toBeHidden()
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  await expect(card).toBeHidden()
  await expect(tip).toHaveCount(0)

  await page.locator("#id-splashscreen-play").click()
  await expect(tip).toHaveText("Drag me to walk around")
  await page.waitForTimeout(1100)
  const player = page.locator('.player-pin[aria-label="Player"]')
  const box = await player.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + 80, box.y + 60, { steps: 5 })
  await page.mouse.up()
  await expect(tip).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("webwigo-move-tip"))).toBe("seen")
})

test("Phone skin has a status bar and tabs, and the GPS skin's keys work", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const nextSkin = () => page.evaluate(() => document.getElementById("id-emulator-look").click())
  const panel = page.locator("#emulator-panel")
  await nextSkin()
  await expect(page.locator("html")).toHaveAttribute("data-emulator-look", "phone")
  await expect(panel.locator("#id-emulator-status")).toBeVisible()
  await expect(panel.locator("#id-emulator-status .status-time")).toHaveText(/^\d{1,2}:\d\d$/)
  await expect(panel.locator(".mobile-category-bar")).toBeHidden()
  // Before Play the Phone shows a home screen: shortcuts and a description widget.
  await expect(panel.locator(".wig-splash-about")).toBeVisible()
  const sound = page.locator("#id-webwigo-audio-toggle")
  await expect(sound).toHaveAttribute("aria-pressed", "true")
  await panel.locator('.wig-splash-apps [data-app="sound"]').click()
  await expect(sound).toHaveAttribute("aria-pressed", "false")
  // Off shows on the shortcut itself, and a long description stays clear of the dock.
  const shortcut = panel.locator('.wig-splash-apps [data-app="sound"]')
  await expect(shortcut).toHaveAttribute("aria-pressed", "false")
  expect(await shortcut.locator("span").evaluate(node => getComputedStyle(node, "::after").content)).toContain("off")
  await shortcut.click()
  await expect(shortcut).toHaveAttribute("aria-pressed", "true")
  await shortcut.click()
  expect(await panel.locator(".wig-splash-about").evaluate(about => {
    about.appendChild(document.createElement("p")).textContent = Array(60).fill("A long description of the creek.").join(" ")
    const dock = about.closest("#id-splashscreen").querySelector(".wig-splash-dock").getBoundingClientRect()
    return dock.height > 40 && about.getBoundingClientRect().bottom <= dock.top
  })).toBe(true)
  await panel.locator('.wig-splash-apps [data-app="settings"]').click()
  await expect(page.locator("#id-emulator-look")).toBeVisible()
  await page.keyboard.press("Escape")
  // A phone has no Emulator window, so the skin setting is greyed out there.
  await page.setViewportSize({ width: 390, height: 760 })
  await expect(page.locator("#id-emulator-look")).toBeDisabled()
  await expect(page.locator("#id-emulator-look")).toContainText("Desktop only")
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(page.locator("#id-emulator-look")).toBeEnabled()
  await page.keyboard.press("Escape")
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(panel.locator(".mobile-title")).toBeVisible()
  // The tabs open a category and close it again.
  const tasks = panel.locator('.mobile-category-bar button[data-category="4"]')
  await tasks.click()
  await expect(page.locator("#id-listscreen")).toHaveAttribute("data-category", "4")
  await expect(page.locator("#id-listscreen")).toBeVisible()
  await tasks.click()
  await expect(page.locator("#id-mainscreen")).toBeVisible()

  await nextSkin()
  await expect(page.locator("html")).toHaveAttribute("data-emulator-look", "gps")
  await expect(panel.locator(".mobile-category-bar")).toBeHidden()
  const key = name => panel.locator("#id-emulator-keys").getByRole("button", { name, exact: true })
  await expect(page.locator("#id-mainscreen-items-1")).toHaveClass(/gps-sel/)
  await key("Down").click()
  await expect(page.locator("#id-mainscreen-items-2")).toHaveClass(/gps-sel/)
  await expect(page.locator("#id-mainscreen-items-1")).not.toHaveClass(/gps-sel/)
  await key("Up").click()
  await key("Up").click()
  await expect(page.locator("#id-mainscreen-items-4")).toHaveClass(/gps-sel/)
  await key("ENTER").click()
  await expect(page.locator("#id-listscreen")).toHaveAttribute("data-category", "4")
  await expect(page.locator("#id-listscreen")).toBeVisible()
  await key("BACK").click()
  await expect(page.locator("#id-mainscreen")).toBeVisible()
  // MAP brings the map back to the player.
  const centre = () => page.evaluate(() => document.querySelector(".leaflet-map-pane").style.transform)
  const start = await centre()
  await page.mouse.move(300, 400)
  await page.mouse.down()
  await page.mouse.move(500, 520, { steps: 4 })
  await page.mouse.up()
  await expect.poll(centre).not.toBe(start)
  const moved = await centre()
  await key("MAP").click()
  await expect.poll(centre).not.toBe(moved)
  // Other skins leave no highlight or keys behind.
  await nextSkin()
  await expect(panel.locator("#id-emulator-keys")).toBeHidden()
  await expect(panel.locator(".gps-sel")).toHaveCount(0)
})

test("Phone skin's main menu is a home screen of tiles with the list on a second page", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.evaluate(() => document.getElementById("id-emulator-look").click())
  await expect(page.locator("html")).toHaveAttribute("data-emulator-look", "phone")
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await page.locator("#id-detailscreen-ok").click()
  await page.locator("#id-listscreen-back").click()
  const home = page.locator("#id-mainscreen")
  await expect(home).toBeVisible()
  const pages = home.locator(".wig-home-pages")
  const dots = home.locator(".wig-home-dots button")
  const scrolled = () => pages.evaluate(node => Math.round(node.scrollLeft / node.clientWidth))
  // Page one: four tiles side by side in pairs, the tab bar waits for the lists.
  await expect(page.locator("#emulator-panel .mobile-category-bar")).toBeHidden()
  const tile = n => page.locator("#id-mainscreen-items-" + n)
  const one = await tile(1).boundingBox(), two = await tile(2).boundingBox(), three = await tile(3).boundingBox()
  expect(Math.abs(one.y - two.y)).toBeLessThan(2)
  expect(three.y).toBeGreaterThan(one.y + one.height - 2)
  await expect(tile(3)).toContainText("Test token")
  await expect(dots.first()).toHaveAttribute("aria-current", "true")
  // The second dot turns to the list, which opens a category as the tile does.
  await dots.nth(1).click()
  await expect.poll(scrolled).toBe(1)
  await expect(dots.nth(1)).toHaveAttribute("aria-current", "true")
  const row = home.locator('.wig-home-row[data-category="3"]')
  await expect(row).toBeVisible()
  await expect(row).toContainText("Test tool")
  await row.click()
  await expect(page.locator("#id-listscreen")).toHaveAttribute("data-category", "3")
  // Back lands on the page it left from.
  await page.locator("#id-listscreen-back").click()
  await expect(home).toBeVisible()
  await expect.poll(scrolled).toBe(1)
  // A mouse drags the pages like a finger, without opening what it started on.
  const box = await pages.boundingBox()
  await page.mouse.move(box.x + 40, box.y + 100)
  await page.mouse.down()
  await page.mouse.move(box.x + 160, box.y + 100, { steps: 6 })
  await page.mouse.move(box.x + 300, box.y + 100, { steps: 6 })
  await page.mouse.up()
  await expect.poll(scrolled).toBe(0)
  await expect(home).toBeVisible()
  await expect(dots.first()).toHaveAttribute("aria-current", "true")
  // A new cartridge always opens on the tiles.
  await dots.nth(1).click()
  await expect.poll(scrolled).toBe(1)
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await page.locator("#id-detailscreen-ok").click()
  await page.locator("#id-listscreen-back").click()
  await expect(home).toBeVisible()
  await expect.poll(scrolled).toBe(0)
  await expect(dots.first()).toHaveAttribute("aria-current", "true")
  // Other skins keep the plain menu.
  await page.evaluate(() => document.getElementById("id-emulator-look").click())
  await expect(home.locator(".wig-home-list")).toBeHidden()
  await expect(home.locator(".wig-home-dots")).toBeHidden()
})

test("Settings switches the emulator skin and remembers it", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const look = page.locator("#id-emulator-look")
  const root = page.locator("html")
  await expect(root).toHaveAttribute("data-emulator-look", "default")
  await page.locator("#id-webwigo-more-menu").click()
  await expect(look).toContainText("Default")
  await look.click()
  await expect(look).toContainText("Phone")
  await expect(root).toHaveAttribute("data-emulator-look", "phone")
  // The menu stays open so the looks can be compared.
  await look.click()
  await expect(look).toContainText("GPS")
  // The GPS look shows the simulated position under its screen.
  await expect(page.locator("#id-emulator-gps")).toBeVisible()
  await expect(page.locator("#id-emulator-gps")).toHaveText(/^[NS]\d{2}° \d{2}\.\d{3}\s+[EW]\d{3}° \d{2}\.\d{3}$/)
  await look.click()
  await expect(look).toContainText("Cartographer")
  await expect(page.locator("#emulator-panel")).toHaveCSS("color", "rgb(59, 42, 20)")
  await expect(page.locator("#emulator-panel")).toHaveCSS("background-image", /chart\.svg/)

  await page.reload({ waitUntil: "networkidle" })
  await expect(root).toHaveAttribute("data-emulator-look", "cartographer")
})

for (const mode of ["window", "sheet", "phone"]) {
  test("Play stays at the bottom and Back is centered in " + mode, async ({ page }) => {
    if (mode === "phone") await page.setViewportSize({ width: 390, height: 844 })
    if (mode === "sheet") await page.locator("#id-mobile-layout").evaluate(button => { button.click(); button.click() })
    await load(page, "gameplay.lua", fixture("gameplay.lua"))
    const panel = page.locator("#emulator-panel")
    const play = page.locator("#id-splashscreen-play")
    const bottom = async () => {
      const button = await play.boundingBox()
      const frame = await panel.boundingBox()
      return Math.round(frame.y + frame.height - button.y - button.height)
    }
    await expect.poll(bottom).toBe(12)
    await page.locator("#id-splashscreen-description").evaluate(el => {
      const extra = document.createElement("p")
      extra.textContent = "Trail description. ".repeat(500)
      el.append(extra)
      el.scrollTop = el.scrollHeight
    })
    await expect.poll(bottom).toBe(12)
    await play.click()
    await message(page).getByRole("button", { name: "Gameplay" }).click()
    await message(page).getByRole("button", { name: "Ok" }).click()
    const back = page.locator(mode === "phone" ? ".screen-back" : mode === "sheet" ? ".mobile-back" : ".window-back")
    await expect(back).toBeVisible()
    await expect(back).toHaveAccessibleName(/Back|Close/)
    await expect.poll(() => back.evaluate(button => {
      const r = button.getBoundingClientRect()
      const h = button.parentElement.getBoundingClientRect()
      return [r.width, r.height, Math.abs(r.top + r.height / 2 - h.top - h.height / 2) <= 1]
    })).toEqual([46, 46, true])
    await back.click()
    await expect(page.locator("#id-detailscreen-desc")).toBeHidden()
  })
}

test("the poster picture fills the width even when it is smaller", async ({ page }) => {
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await page.reload({ waitUntil: "networkidle" })
    await load(page, "Curse.gwz", fixture("cartridges/Curse.gwz"))
    const poster = page.locator("#id-splashscreen-img")
    await expect.poll(() => poster.evaluate(image => image.complete && image.naturalWidth)).toBeGreaterThan(1)
    // The Curse poster is 230 pixels wide, smaller than either screen, and
    // still runs across the whole poster screen at its own shape.
    const [width, height, natural, naturalHeight, across] = await poster.evaluate(image => [
      image.getBoundingClientRect().width, image.getBoundingClientRect().height,
      image.naturalWidth, image.naturalHeight, image.parentElement.clientWidth])
    expect(natural).toBeLessThan(width)
    expect(Math.abs(width - across)).toBeLessThan(2)
    expect(Math.abs(height / width - naturalHeight / natural)).toBeLessThan(0.02)
  }
})

test("an archive cartridge shows its poster before Play", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" })
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64")
  const source = String(fixture("media.lua")).replace(/return cart\s*$/, `
poster = Wherigo.ZMedia(cart)
poster.Resources = { { Type = "png", Filename = "poster.png", Directives = {} } }
cart.Media = poster
return cart
`)
  await load(page, "poster.gwz", await archive({ "cartridge.lua": source, "poster.png": png }))
  const poster = page.locator("#id-splashscreen-img")
  await expect(poster).toHaveAttribute("src", /^blob:/)
  await expect.poll(() => poster.evaluate(image => image.naturalWidth)).toBe(1)
})

test("the vertical phone layout lists five categories and returns from the map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  // Settings > Screen layout goes from Automatic to the sheet and then this layout.
  const layout = page.locator("#id-mobile-layout")
  await expect(layout).toContainText("Automatic")
  await layout.evaluate(button => button.click())
  await expect(layout).toContainText("Sheet")
  await layout.evaluate(button => button.click())
  await expect(layout).toContainText("Vertical")
  await expect(page.locator("html")).toHaveAttribute("data-mobile-layout", "vertical")

  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await expect(page.locator("#id-splashscreen-play")).toHaveCSS("border-radius", "14px")
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  // Every screen but the menu turns the blue bar into its own top bar:
  // a round Back at the top left and the screen's name in the middle.
  const back = page.locator("#screen-bar .screen-back")
  const title = page.locator("#screen-bar .screen-where")
  // Answering the last message lands on the map, not on the menu.
  await expect(title).toHaveText("Map")
  await expect(page.locator("#id-emul")).toBeHidden()
  await back.click()
  await back.click()
  await back.click()

  // Home: four cartridge categories, then the map, with the position below.
  // The menu has nothing to go back to, so the toolbar returns.
  await expect(page.locator("#screen-bar")).toBeHidden()
  await expect(page.locator("#id-toolbar-reload")).toBeVisible()
  const panel = page.locator("#emulator-panel")
  await expect(page.locator("#id-mainscreen .wig-btn-large")).toHaveCount(4)
  await expect(page.locator("#id-mainscreen-items-4")).toBeVisible()
  await expect(page.getByRole("navigation", { name: "Cartridge categories" })).toBeHidden()
  const mapRow = panel.getByRole("button", { name: "Map" })
  const tasks = await page.locator("#id-mainscreen-items-4").boundingBox()
  expect((await mapRow.boundingBox()).y).toBeGreaterThanOrEqual(tasks.y + tasks.height - 1)
  const position = page.locator("#id-mobile-position")
  await expect(position).toHaveText(/^[NS]\d{2}° \d{2}\.\d{3}\s+[EW]\d{3}° \d{2}\.\d{3}$/)
  expect((await position.boundingBox()).y + (await position.boundingBox()).height).toBeCloseTo(760, 0)

  await mapRow.click()
  await expect(title).toHaveText("Map")
  await expect(page.locator("#id-emul")).toBeHidden()
  await expect(back).toHaveAttribute("aria-label", "Back to Menu")
  await back.click()
  await expect(page.locator("#id-mainscreen-items-1")).toBeVisible()

  await page.locator("#id-mainscreen-items-3").click()
  await expect(title).toHaveText("Inventory")
  await expect(back).toHaveAttribute("aria-label", "Back to Menu")
  await back.click()
  await expect(page.locator("#id-mainscreen-items-1")).toBeVisible()
})

test("the Shortcut bar setting brings back the icon row on desktop only", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  const bar = page.locator("#menu-shortcuts")
  await expect(bar).toBeHidden()
  await page.locator("#id-webwigo-more-menu").click()
  const toggle = page.getByRole("button", { name: "Shortcut bar" })
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("Escape")
  await expect(bar).toBeVisible()
  await expect(page.locator("#id-builder-tools")).toBeHidden()
  await expect(page.locator("#id-tab-btn-load")).toBeHidden()
  await expect(bar.getByRole("button", { name: "Cartridge info" })).toBeDisabled()

  await bar.getByRole("button", { name: "Load cartridge", exact: true }).click()
  await expect(page.locator("#id-tab-load-toaster")).toBeVisible()
  await page.locator("#id-load-loc-inp").setInputFiles({
    name: "gameplay.lua", buffer: fixture("gameplay.lua"), mimeType: "application/octet-stream",
  })
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  await expect(bar.getByRole("button", { name: "Cartridge info" })).toBeEnabled()
  // The bar has no Play: the start card starts the cartridge, then the bar shows Stop.
  await expect(bar.getByRole("button", { name: "Play cartridge" })).toBeHidden()
  await page.locator("#id-splashscreen-play").click()
  await expect(bar.getByRole("button", { name: "Stop cartridge" })).toBeVisible()
  await bar.getByRole("button", { name: "Code" }).click()
  await expect(page.locator("#section-code")).toHaveClass(/active/)
  await bar.getByRole("button", { name: "Map" }).click()
  await expect(page.locator("#section-emap")).toHaveClass(/active/)

  await page.setViewportSize({ width: 390, height: 760 })
  await expect(bar).toBeHidden()
  await expect(page.locator("#id-builder-tools")).toBeVisible()
  await page.setViewportSize({ width: 1280, height: 800 })
  await expect(bar).toBeVisible()
  await page.locator("#id-webwigo-more-menu").click()
  await toggle.click()
  await expect(bar).toBeHidden()
  await expect(page.locator("#id-builder-tools")).toBeVisible()
})

test("Cartographer skin makes OK a wax seal on messages", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.evaluate(() => localStorage.setItem("webwigo-emulator-look", "atlas"))
  await page.reload({ waitUntil: "networkidle" })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  // A long label is written under a star seal, and the second button stays a label.
  const first = message(page).getByRole("button", { name: "Gameplay" })
  await expect(first).toHaveAttribute("data-seal", "mark")
  await expect(first).toHaveCSS("background-image", /wax-seal-star\.svg/)
  await expect(message(page).getByRole("button", { name: "Timer" })).not.toHaveAttribute("data-seal")
  await first.click()
  const ok = message(page).getByRole("button", { name: "Ok" })
  await expect(ok).toHaveAttribute("data-seal", "word")
  await expect(ok).toHaveCSS("background-image", /wax-seal\.svg/)
  await expect(ok).toHaveCSS("text-transform", "uppercase")
  const box = await ok.boundingBox()
  expect(Math.round(box.width)).toBe(88)
  expect(Math.round(box.height)).toBe(88)
  await ok.click()
  await expect(ok).toBeHidden()
  await page.evaluate(() => localStorage.removeItem("webwigo-emulator-look"))
})

test("Debug panel opens from Tools and every page stays reachable", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const mapTop = () => page.locator("#id-emap").evaluate(node => Math.round(node.getBoundingClientRect().top))
  const tools = async name => {
    await page.locator("#id-builder-tools").click()
    await page.getByRole("button", { name, exact: true }).click()
  }
  const debugPanel = page.locator("#id-debug-panel")
  await tools("Debug panel")
  await page.keyboard.press("Escape")
  await expect(debugPanel).toBeVisible()
  // The map and the toolbar stay where they are.
  expect(await mapTop()).toBe(48)
  expect(await page.evaluate(() => document.body.scrollTop)).toBe(0)
  const box = await debugPanel.boundingBox()
  expect(Math.round(box.y + box.height)).toBe(800)

  await tools("Code")
  await expect(page.locator("#section-code")).toHaveClass(/active/)
  await page.getByRole("link", { name: "Back to Map", exact: true }).click()
  await expect(page.locator("#section-emap")).toHaveClass(/active/)
  await expect.poll(mapTop).toBe(48)
  await expect(debugPanel).toBeVisible()
  await tools("Debug panel")
  await expect(debugPanel).toBeHidden()
  await page.evaluate(() => localStorage.removeItem("webwigo-debug-panel"))
})

test("the light Default skin keeps its blue tint and outline throughout desktop Window and Sheet", async ({ page }) => {
  await load(page, "Creekside Adventure.gwz", fixture("cartridges/Creekside Adventure.gwz"))
  const panel = page.locator("#emulator-panel")
  const tint = "rgb(228, 236, 245)"
  const edge = /rgb\(112, 142, 178\) 0px 0px 0px 2px/
  async function checkFrame() {
    await expect(panel).toHaveCSS("background-color", tint)
    await expect(panel.locator(".ui-dialog-titlebar")).toHaveCSS("background-color", tint)
    await expect(panel).toHaveCSS("box-shadow", edge)
  }
  await checkFrame()
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toBeVisible()
  await checkFrame()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(page.locator("#id-mainscreen")).toBeVisible()
  await checkFrame()
  await page.locator("#id-mainscreen-items-1").click()
  await expect(page.locator("#id-listscreen")).toBeVisible()
  await checkFrame()

  await page.locator("#id-mobile-layout").evaluate(button => { button.click(); button.click() })
  await expect(page.locator("html")).toHaveAttribute("data-desktop-layout", "sheet")
  await checkFrame()
  await expect(panel.locator("#id-emul")).toHaveCSS("background-color", tint)
  await page.locator("#id-listscreen button:visible").first().click()
  await expect(page.locator("#id-detailscreen")).toBeVisible()
  await checkFrame()

  await page.locator("#id-webwigo-more-menu").click()
  const dark = page.getByRole("button", { name: "Dark mode" })
  await dark.click()
  await expect(panel).toHaveCSS("background-color", "rgb(18, 31, 61)")
  await expect(panel).not.toHaveCSS("box-shadow", edge)
  await expect(panel).not.toHaveCSS("box-shadow", /120px/)
  await dark.click()
  await checkFrame()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel).not.toHaveCSS("background-color", tint)
  await expect(panel).not.toHaveCSS("box-shadow", edge)
})

test("Dark mode switches the whole site to the Midnight look and is remembered", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const root = page.locator("html")
  await expect(root).not.toHaveAttribute("data-theme", "dark")
  await page.locator("#id-webwigo-more-menu").click()
  const toggle = page.getByRole("button", { name: "Dark mode" })
  await expect(toggle).toHaveAttribute("aria-pressed", "false")
  await toggle.click()
  await expect(toggle).toHaveAttribute("aria-pressed", "true")
  await expect(root).toHaveAttribute("data-theme", "dark")
  await expect(page.locator("#header")).toHaveCSS("background-color", "rgb(11, 58, 134)")
  // The phone browser's own bar follows the toolbar.
  await expect(page.locator("meta[name=theme-color]")).toHaveAttribute("content", "#0b3a86")
  await expect(page.locator("#emulator-panel")).toHaveCSS("background-color", "rgb(18, 31, 61)")
  // The main action is a white button; nothing in the toolbar is orange.
  await expect(page.locator("#id-splashscreen-play")).toHaveCSS("background-color", "rgb(255, 255, 255)")
  await expect(page.locator("#id-tab-btn-playstop")).not.toHaveCSS("background-color", "rgb(255, 127, 53)")
  await expect(page.locator("#id-emap .leaflet-tile-pane")).toHaveCSS("filter", /invert/)
  // The floating window has no block of colour hanging under it.
  await expect(page.locator("#emulator-panel")).not.toHaveCSS("box-shadow", /120px/)

  await page.reload({ waitUntil: "networkidle" })
  await expect(root).toHaveAttribute("data-theme", "dark")
  await page.locator("#id-webwigo-more-menu").click()
  await page.getByRole("button", { name: "Dark mode" }).click()
  await expect(root).not.toHaveAttribute("data-theme", "dark")
  await expect(page.locator("#header")).not.toHaveCSS("background-color", "rgb(10, 47, 107)")
  await expect(page.locator("meta[name=theme-color]")).toHaveAttribute("content", "#1a6ee0")
})

test("a phone opens on the welcome card under the green pin, with no Reload yet", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await page.reload()
  const card = page.locator("#id-start-card")
  await expect(card).toBeVisible()
  await expect(card.locator(".start-drop-hint")).toBeHidden()
  await expect(page.locator("#id-toolbar-reload")).toBeHidden()
  const pin = await page.locator('.player-pin[aria-label="Player"]').boundingBox()
  const box = await card.boundingBox()
  expect(box.y).toBeGreaterThan(pin.y + pin.height - 12)
  expect(box.y + box.height).toBeLessThanOrEqual(760)
  await expect(page.locator("#id-start-choose")).toBeInViewport({ ratio: 1 })

  // A short phone keeps the button on screen.
  await page.setViewportSize({ width: 320, height: 568 })
  await expect(page.locator("#id-start-choose")).toBeInViewport({ ratio: 1 })

  await page.setViewportSize({ width: 390, height: 760 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await expect(card).toBeHidden()
  await expect(page.locator("#id-toolbar-reload")).toBeVisible()
})

test("Escape keeps the Emulator, which is titled with the cartridge name", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const panel = page.locator("#emulator-panel")
  await expect(panel.locator(".ui-dialog-title")).toHaveText("Synthetic gameplay fixture")
  await page.locator("#id-splashscreen-play").focus()
  await page.keyboard.press("Escape")
  await expect(panel).toBeVisible()
  // Play is on the start card only; the toolbar shows no Play button.
  await expect(page.locator("#id-tab-btn-playstop")).toBeHidden()
})

test("before a cartridge is loaded the phone menu opens on Settings", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await page.reload()
  await page.locator("#id-builder-tools").click()
  await expect(page.getByRole("button", { name: "Show hidden zones" })).toBeVisible()
  await expect(page.locator("#id-tab-btn-info")).toBeHidden()
})

test("the Emulator steps aside on the Code page and returns with the map", async ({ page }) => {
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const panel = page.locator("#emulator-panel")
  await expect(panel).toBeVisible()
  await page.locator("#id-builder-tools").click()
  await page.locator("#id-tab-btn-code").click()
  await expect(page.locator(".fp-section.active")).toHaveId("section-code")
  await expect(panel).toBeHidden()
  await page.getByRole("link", { name: "Back to Map" }).click()
  await expect(page.locator(".fp-section.active")).toHaveId("section-emap")
  await expect(panel).toBeVisible()
})

test("the vertical layout shows the poster full width with Play along the bottom", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 })
  await page.locator("#id-mobile-layout").evaluate(button => { button.click(); button.click() })
  await expect(page.locator("html")).toHaveAttribute("data-mobile-layout", "vertical")
  await load(page, "Creekside Adventure.gwz", fixture("cartridges/Creekside Adventure.gwz"))
  const poster = page.locator("#id-splashscreen-img")
  await expect.poll(() => poster.evaluate(image => image.complete && image.naturalWidth)).toBeGreaterThan(1)
  const picture = await poster.boundingBox()
  const scroller = await page.locator("#id-splashscreen-description").boundingBox()
  expect(picture.y).toBeGreaterThanOrEqual(scroller.y)
  // It comes after the description and scrolls with it, at most half the
  // screen tall.
  expect(picture.height).toBeLessThanOrEqual(664 * 0.45 + 1)
  // The picture fills the width, as in the official player.
  expect(Math.abs(picture.width - await poster.evaluate(image => image.parentElement.clientWidth))).toBeLessThan(2)
  const play = await page.locator("#id-splashscreen-play").boundingBox()
  const panel = await page.locator("#emulator-panel").boundingBox()
  expect(panel.y + panel.height - (play.y + play.height)).toBeLessThan(24)
})

test("a phone opens a loaded cartridge's poster full screen, fixed until Play", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.reload()
  // No message after Play, so the map shows straight away.
  const source = String(fixture("gameplay.lua")).replace(/function cart:OnStart\(\)/, "function cart:OnStartUnused()")
  await load(page, "quiet.lua", Buffer.from(source))
  const panel = page.locator("#emulator-panel")
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  // The poster fills the screen from the menu bar down.
  await expect(panel).toHaveClass(/mobile-player-expanded/)
  await expect(panel).toHaveClass(/mobile-message-locked/)
  const header = await page.locator("#header").boundingBox()
  await expect.poll(async () => Math.round((await panel.boundingBox()).y)).toBe(Math.round(header.y + header.height))
  expect(Math.round((await panel.boundingBox()).y + (await panel.boundingBox()).height)).toBe(844)
  await expect(page.locator("#emulator-panel .mobile-view-map")).toBeHidden()
  await expect(page.locator("#emulator-panel .mobile-player-toggle")).toBeHidden()
  // No swipe shrinks or hides it.
  const bar = await panel.locator(".ui-dialog-titlebar").boundingBox()
  for (const distance of [80, 300]) {
    await page.mouse.move(bar.x + 120, bar.y + bar.height / 2)
    await page.mouse.down()
    await page.mouse.move(bar.x + 120, bar.y + bar.height / 2 + distance, { steps: 6 })
    await page.mouse.up()
    await expect(panel).toHaveClass(/mobile-player-expanded/)
  }
  // Play brings the usual sheet back, with the green pin centred above it.
  await page.locator("#id-splashscreen-play").click()
  await expect(panel).not.toHaveClass(/mobile-player-(expanded|hidden)/)
  await expect.poll(async () => {
    const sheet = await panel.boundingBox()
    const pin = await page.locator('.player-pin[aria-label="Player"]').boundingBox()
    return Math.abs(pin.y + pin.height / 2 - (header.y + header.height + sheet.y) / 2) <= 4
  }).toBe(true)
})

test("a waiting message on a phone cannot be swiped down to the map", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  const panel = page.locator(".emulator-dialog")
  await expect(panel).toHaveClass(/mobile-message-locked/)
  const before = await panel.boundingBox()
  const bar = await panel.locator(".ui-dialog-titlebar").boundingBox()
  for (const distance of [80, 300]) {
    await page.mouse.move(bar.x + 120, bar.y + bar.height / 2)
    await page.mouse.down()
    await page.mouse.move(bar.x + 120, bar.y + bar.height / 2 + distance, { steps: 6 })
    await page.mouse.up()
    await expect(panel).not.toHaveClass(/mobile-player-hidden/)
    expect(Math.round((await panel.boundingBox()).y)).toBe(Math.round(before.y))
  }
  // Once it is answered the sheet moves again.
  await message(page).getByRole("button", { name: "Gameplay" }).click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await expect(panel).not.toHaveClass(/mobile-message-locked/)
})

test("an iPhone-style keyboard moves nothing: the toolbar and panel stay put", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const imageFile = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 400
    canvas.height = 400
    return canvas.toDataURL().split(",")[1]
  }), "base64")
  const source = [
    'local Wherigo = require "Wherigo"',
    'local cart = Wherigo.ZCartridge()',
    'cart.Name = "Keyboard fixture"',
    'local picture = Wherigo.ZMedia(cart)',
    'picture.Resources = {{Type = "png", Filename = "cover.png"}}',
    'local input = Wherigo.ZInput(cart)',
    'input.Text = "What is written on the cover?"',
    'input.InputType = "Text"',
    'input.Media = picture',
    'function input:OnGetInput(answer) Wherigo.MessageBox{Text = "Received: " .. tostring(answer)} end',
    'function cart:OnStart() Wherigo.GetInput(input) end',
    'return cart',
  ].join("\n")
  await load(page, "keyboard.gwz", await archive({ "cartridge.lua": source, "cover.png": imageFile }))
  await page.locator("#id-splashscreen-play").click()
  const input = page.getByRole("textbox", { name: "Answer" })
  await expect(input).toBeVisible()
  await input.focus()

  // An iPhone keeps the page its full height, slides it up by offsetTop and
  // reports only the part above the keyboard as visible.
  const keyboard = (height, offsetTop) => page.evaluate(([height, offsetTop]) => {
    Object.defineProperty(window.visualViewport, "height", { configurable: true, get: () => height })
    Object.defineProperty(window.visualViewport, "offsetTop", { configurable: true, get: () => offsetTop })
    // An iPhone also reports window.innerHeight as only the visible part.
    Object.defineProperty(window, "innerHeight", { configurable: true, get: () => height })
    window.visualViewport.dispatchEvent(new Event("resize"))
  }, [height, offsetTop])
  // Layout coordinates include the part Safari panned offscreen. Measure the
  // toolbar, panel and answer from the visible top. The bottom must fit too.
  const panel = page.locator(".emulator-dialog")
  const places = async () => {
    const box = await panel.boundingBox()
    const top = await page.evaluate(() => visualViewport.offsetTop)
    const answer = await input.boundingBox()
    return {
      header: Math.round((await page.locator("#header").boundingBox()).y - top),
      panel: Math.round(box.y - top), bottom: Math.round(box.y + box.height - top),
      answer: Math.round(answer.y - top), answerEnd: Math.round(answer.y + answer.height - top)
    }
  }
  const before = await places()
  expect(before.header).toBe(0)
  for (const [height, offsetTop] of [[400, 0], [400, 120], [400, 360]]) {
    await keyboard(height, offsetTop)
    await expect.poll(places).toEqual({ ...before, bottom: height })
    const visible = await places()
    expect(visible.answer).toBeGreaterThanOrEqual(visible.panel)
    expect(visible.answerEnd).toBeLessThan(height)
    await expect(page.locator("#id-emap")).toHaveCSS("visibility", "hidden")
  }
  await keyboard(760, 0)
  await expect.poll(places).toEqual(before)
  await input.fill("iron")
  await input.press("Enter")
  await expect(message(page)).toContainText("Received: iron")
})

test("the Load panel goes away when you press Play, click elsewhere or press Escape", async ({ page }) => {
  await page.goto("/")
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  const panel = page.locator("#id-tab-load-toaster")
  await page.locator("#id-tab-btn-load").click()
  await expect(panel).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
  await page.locator("#id-tab-btn-load").click()
  await expect(panel).toBeVisible()
  await page.locator("#id-splashscreen-play").click()
  await expect(panel).toBeHidden()
})

test("a pinch on a touch screen cannot zoom the page away from its menus", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 760 }, hasTouch: true, isMobile: true })
  const page = await context.newPage()
  await page.goto("/")
  await expect(page.locator('meta[name="viewport"]')).toHaveAttribute("content", /user-scalable=no/)
  await expect(page.locator(".leaflet-container")).toBeVisible()
  // Safari's own pinch events and two-finger moves are refused outside the map.
  const refused = await page.evaluate(() => {
    const fire = (target, type, touches) => {
      const event = new Event(type, { bubbles: true, cancelable: true })
      if (touches) event.touches = touches
      target.dispatchEvent(event)
      return event.defaultPrevented
    }
    return {
      gesture: fire(document.body, "gesturestart"),
      twoFingers: fire(document.querySelector("#header"), "touchmove", [{}, {}]),
      oneFinger: fire(document.querySelector("#header"), "touchmove", [{}]),
      map: fire(document.querySelector(".leaflet-container"), "touchmove", [{}, {}])
    }
  })
  expect(refused).toEqual({ gesture: true, twoFingers: true, oneFinger: false, map: false })
  // No part of the game asks the browser for a pinch zoom of its own.
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  await expect(message(page)).toContainText("Choose a test")
  expect(await page.evaluate(() => [...document.querySelectorAll("body, body *")]
    .filter(node => !node.closest(".leaflet-container") && /auto|pinch-zoom|manipulation/.test(getComputedStyle(node).touchAction)).length)).toBe(0)
  await context.close()
})

test("on a phone the answer box sits near the top, above the picture, in a full height panel", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 760 })
  const imageFile = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas")
    canvas.width = 400
    canvas.height = 400
    return canvas.toDataURL().split(",")[1]
  }), "base64")
  const source = [
    'local Wherigo = require "Wherigo"',
    'local cart = Wherigo.ZCartridge()',
    'cart.Name = "Answer on top"',
    'local picture = Wherigo.ZMedia(cart)',
    'picture.Resources = {{Type = "png", Filename = "cover.png"}}',
    'local input = Wherigo.ZInput(cart)',
    'input.Text = "What is written on the cover?"',
    'input.InputType = "Text"',
    'input.Media = picture',
    'function cart:OnStart() Wherigo.GetInput(input) end',
    'return cart',
  ].join("\n")
  await load(page, "top.gwz", await archive({ "cartridge.lua": source, "cover.png": imageFile }))
  await page.locator("#id-splashscreen-play").click()
  const form = page.locator("#id-getinput-form")
  await expect(form).toBeVisible()
  const box = async locator => locator.boundingBox()
  // The answer stays directly under the toolbar with the prompt and picture below.
  await expect.poll(async () => Math.round((await box(page.locator(".emulator-dialog"))).y)).toBe(58)
  const answer = await box(form)
  const prompt = await box(page.locator("#id-getinput-prompt"))
  expect(answer.y).toBeLessThan(58 + 30)
  expect(prompt.y).toBeGreaterThanOrEqual(answer.y + answer.height)
  expect((await box(page.locator("#id-getinput-img"))).y).toBeGreaterThanOrEqual(prompt.y + prompt.height)
  await expect(page.getByRole("textbox", {name:"Answer"})).toHaveAccessibleDescription("What is written on the cover?")
  const field = await box(page.locator("#id-getinput-value"))
  const ok = await box(page.locator("#id-getinput-submit"))
  // OK sits inside the right end of the answer box, as one control.
  expect(ok.y).toBeGreaterThan(field.y)
  expect(ok.y + ok.height).toBeLessThan(field.y + field.height)
  expect(ok.x + ok.width).toBeLessThan(field.x + field.width)
  expect(Math.round(field.y + field.height / 2)).toBe(Math.round(ok.y + ok.height / 2))
  // Cancel waits at the foot of the screen, below the picture.
  const cancel = await box(page.locator("#id-getinput-back"))
  const picture = await box(page.locator("#id-getinput-img"))
  expect(cancel.y).toBeGreaterThanOrEqual(picture.y + picture.height)
  expect(cancel.y + cancel.height).toBeGreaterThan(760 - 40)
  expect(cancel.y + cancel.height).toBeLessThanOrEqual(760)
  // High enough to clear a keyboard that covers the lower half of the screen.
  expect(answer.y + answer.height).toBeLessThan(380)
  expect(await page.locator("#id-getinput-value").evaluate(node => parseFloat(getComputedStyle(node).fontSize))).toBeGreaterThanOrEqual(16)
})

test("a zone's compass sits at the bottom, just above the buttons, on every layout", async ({ page }) => {
  const lua = fixture("gameplay.lua").toString().replace(/function cart:OnStart\(\)[\s\S]*?return cart/,
    "function cart:OnStart() end\nreturn cart")
  const desc = "Look beside the old gate. ".repeat(60)
  async function openZone() {
    await page.evaluate(description => new Promise(resolve => {
      require(["lib/m_wig"], wig => {
        wig.trigger("evt-wig-refresh-objects", {
          zones: [{ idx: 1, name: "Gate", description, distance: 151, bearing: 90, commands: [] }],
          items: [], inven: [], tasks: [],
        })
        resolve()
      })
    }), desc)
  }
  for (const setup of ["desktop", "sheet", "vertical"]) {
    await page.setViewportSize(setup === "desktop" ? { width: 1280, height: 800 } : { width: 390, height: 760 })
    await page.goto("/", { waitUntil: "networkidle" })
    // Settings > Screen layout goes Automatic, Sheet, Vertical.
    if (setup === "vertical") await page.locator("#id-mobile-layout").evaluate(button => { button.click(); button.click() })
    await load(page, "compass.lua", Buffer.from(lua))
    await page.locator("#id-splashscreen-play").click()
    await expect(page.locator("#id-mainscreen-items-1")).toBeAttached()
    await openZone()
    const category = page.locator("#id-mainscreen-items-1")
    if (await category.isVisible()) await category.click()
    else await page.getByRole("navigation", { name: "Cartridge categories" }).getByRole("button", { name: "Locations" }).click()
    await page.locator("#id-listscreen-items button").first().click()

    const compass = page.locator("#id-detailscreen .wig-compass")
    // The test browser's region is the US, so distances start in feet.
    await expect(compass).toContainText("495ft")
    await expect(compass).toContainText("East · 90°")
    // A long description scrolls under it, so the compass stays in view.
    await expect(compass).toBeInViewport({ ratio: 1 })
    const panel = await page.locator("#id-emul").boundingBox()
    const box = await compass.boundingBox()
    const ok = page.locator("#id-detailscreen-ok")
    if (await ok.isVisible()) {
      const okBox = await ok.boundingBox()
      expect(okBox.y).toBeGreaterThan(box.y + box.height)
      expect(okBox.y + okBox.height).toBeLessThanOrEqual(panel.y + panel.height + 1)
    } else {
      expect(panel.y + panel.height - (box.y + box.height)).toBeLessThan(20)
    }
  }
})

test("Settings switches distances between feet and miles and metres and kilometres", async ({ page }) => {
  const lua = fixture("gameplay.lua").toString().replace(/function cart:OnStart\(\)[\s\S]*?return cart/,
    "function cart:OnStart() end\nreturn cart")
  await load(page, "units.lua", Buffer.from(lua))
  await page.locator("#id-splashscreen-play").click()
  await expect(page.locator("#id-mainscreen-items-1")).toBeVisible()
  await page.evaluate(() => new Promise(resolve => {
    require(["lib/m_wig"], wig => {
      wig.trigger("evt-wig-refresh-objects", {
        zones: [{ idx: 1, name: "Far gate", description: "", distance: 2500, bearing: 0, commands: [] }],
        items: [], inven: [], tasks: [],
      })
      resolve()
    })
  }))
  await page.locator("#id-mainscreen-items-1").click()
  const chip = page.locator("#id-listscreen-items-0-routing")
  await expect(chip).toHaveText("1.5mi")
  await page.locator("#id-listscreen-items-0").click()
  const compass = page.locator("#id-detailscreen .wig-compass-distance")
  await expect(compass).toHaveText("1.5mi")

  const units = page.locator("#id-distance-units")
  await expect(units).toContainText("Imperial")
  await units.evaluate(button => button.click())
  await expect(units).toContainText("Metric")
  await expect(compass).toHaveText("2.5km")
  expect(await page.evaluate(() => localStorage.getItem("webwigo-distance-units"))).toBe("metric")

  await page.reload({ waitUntil: "networkidle" })
  await expect(page.locator("#id-distance-units")).toContainText("Metric")
})

test("Automatic layout swaps between the sheet and the window as the screen turns, keeping the open screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const html = page.locator("html")
  const layout = page.locator("#id-mobile-layout")
  const compact = () => page.evaluate(() => window.webwigoCompactScreen.matches)
  await expect(layout).toContainText("Automatic")
  await load(page, "Creekside Adventure.gwz", fixture("cartridges/Creekside Adventure.gwz"))
  await page.locator("#id-splashscreen-play").click()
  await message(page).getByRole("button", { name: "Ok" }).click()
  await page.locator(".mobile-category-bar button:visible").first().click()
  await page.locator("#id-listscreen button:visible").first().click()
  const detail = page.locator("#id-detailscreen")
  await expect(detail).toBeVisible()

  // Wider than tall: the Emulator window, with the same zone still open.
  await page.setViewportSize({ width: 844, height: 390 })
  await expect.poll(compact).toBe(false)
  await expect(html).toHaveAttribute("data-desktop-layout", "window")
  await expect(page.locator("#id-webwigo-more-menu")).toBeVisible()
  await expect(detail).toBeVisible()
  await expect(page.locator("#emulator-panel")).toHaveClass(/ui-draggable/)

  // Taller than wide again: back to the sheet.
  await page.setViewportSize({ width: 390, height: 844 })
  await expect.poll(compact).toBe(true)
  await expect(html).toHaveAttribute("data-mobile-layout", "sheet")
  await expect(detail).toBeVisible()

  // A manual pick holds when the screen turns, until Automatic is picked again.
  await layout.evaluate(button => button.click())
  await expect(layout).toContainText("Sheet")
  await page.setViewportSize({ width: 600, height: 400 })
  await expect.poll(compact).toBe(true)
  await layout.evaluate(button => { button.click(); button.click() })
  await expect(layout).toContainText("Automatic")
  await expect.poll(compact).toBe(false)
  await expect(detail).toBeVisible()
})

test.describe("motion", () => {
  test.use({ reducedMotion: "no-preference" })

  test("screens say which way they arrive, and the phone sheet glides between sizes", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 760 })
    // The initial inventory arrives in one catalog. Give the player a way to
    // change the count while the category bar is actually on screen.
    const source = fixture("gameplay.lua").toString().replace("return cart", [
      'tool.Commands.Spend = Wherigo.ZCommand{Text = "Spend token", CmdWith = false, Enabled = true}',
      'function tool:OnSpend() token.Visible = false end',
      'return cart',
    ].join("\n"))
    await load(page, "gameplay.lua", Buffer.from(source))
    // The poster and messages fade in; the screen under a closed message fades in.
    await expect(page.locator("#id-splashscreen")).toHaveAttribute("data-enter", "rise")
    await page.locator("#id-splashscreen-play").click()
    await message(page).getByRole("button", { name: "Gameplay" }).click()
    await expect(page.locator("#id-messagebox")).toHaveAttribute("data-enter", "fade")
    // A message only fades in: it does not slide, and its picture does not
    // shrink into place, so nothing shifts as one message follows another.
    // A stand-in, since the real message drops its entrance after a moment.
    expect(await page.locator("#id-emul").evaluate(emul => {
      const screen = document.createElement("div")
      screen.setAttribute("data-enter", "fade")
      screen.innerHTML = '<img class="wig-image" alt="">'
      emul.append(screen)
      const names = [screen, screen.firstChild].map(element => getComputedStyle(element).animationName)
      screen.remove()
      return names
    })).toEqual(["polish-fade", "none"])
    await message(page).getByRole("button", { name: "Ok" }).click()
    // Leave the task and its list, so the menu is what shows.
    await page.getByRole("button", { name: /Back/ }).first().click()
    const closeList = page.getByRole("button", { name: "Close list" })
    await expect(page.locator("#id-detailscreen")).toHaveCount(0)
    if (await closeList.isVisible())
      await closeList.click()
    await expect(page.locator("#id-listscreen")).toHaveCount(0)
    await expect(page.locator("#id-mainscreen")).not.toHaveAttribute("data-enter", /./)

    // A list is one step deeper than the menu, so it comes in from the right,
    // and the sheet slides to its new height instead of jumping there.
    const categories = page.getByRole("navigation", { name: "Cartridge categories" })
    await page.evaluate(() => {
      window.glides = 0
      const animate = Element.prototype.animate
      Element.prototype.animate = function() {
        const animation = animate.apply(this, arguments)
        if (this.id === "emulator-panel")
          window.glides++
        return animation
      }
    })
    await categories.getByRole("button", { name: "Inventory" }).click()
    await expect(page.locator("#id-listscreen")).toHaveAttribute("data-enter", "forward")
    await page.getByRole("button", { name: "Expand" }).click()
    await expect.poll(() => page.evaluate(() => window.glides)).toBeGreaterThan(0)
    // The mark is taken off once the entrance has played.
    await expect(page.locator("#id-listscreen")).not.toHaveAttribute("data-enter", /./)
    const count = categories.getByRole("button", { name: "Inventory" }).locator(".mobile-tab-count")
    await expect(count).toHaveText("2")
    await page.locator("#id-listscreen").getByRole("button", { name: "Test tool" }).click()
    await page.getByRole("button", { name: "Spend token" }).click()
    await expect(count).toHaveText("1")
    await expect(count).toBeVisible()
    await expect(count).toHaveClass(/\bcount-pop\b/)
    await expect(count).toHaveCSS("animation-name", "polish-pop")
  })
})

test("Choose file works while WebWigo is still loading and the file opens once it is ready", async ({ page }) => {
  // Hold back the app modules so the page stays in its loading state.
  let release
  const held = new Promise(resolve => { release = resolve })
  await page.route("**/js/app/app1.js*", async route => { await held; await route.continue() })
  const engine = []
  page.on("request", request => { if (engineSession.test(request.url())) engine.push(request.url()) })
  await page.goto("/")

  const status = page.locator("#id-player-status")
  try {
    await expect(status).toContainText("Loading WebWigo")
    const chooser = page.waitForEvent("filechooser")
    await page.locator("#id-start-choose").click()
    await (await chooser).setFiles({ name: "gameplay.lua", mimeType: "text/plain", buffer: fixture("gameplay.lua") })
    await expect(status).toContainText("gameplay.lua opens when it is ready")
    expect(engine).toHaveLength(0)
  } finally {
    release()
  }

  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  await expect(page.locator("#id-start-card")).toBeHidden()
  await expect(status).toBeHidden()
  expect(engine).toHaveLength(0)
  await page.locator("#id-splashscreen-play").click()
  await expect(page.locator("#id-splashscreen-play")).toBeHidden()
  await expect(message(page)).toContainText("Choose a test")
  expect(engine).toHaveLength(1)
})

test("the green pin lifted by a drag stays inside its picture, so its top is not cut off", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await load(page, "gameplay.lua", fixture("gameplay.lua"))
  await page.locator("#id-splashscreen-play").click()
  const player = page.locator('.player-pin[aria-label="Player"]')
  await page.waitForTimeout(1100)
  const box = await player.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 30, { steps: 5 })
  await expect(player).toHaveClass(/player-lifted/)
  await page.waitForTimeout(300)
  const room = await player.evaluate(el => {
    const svg = el.querySelector("svg").getBoundingClientRect()
    const body = el.querySelector(".player-body").getBoundingClientRect()
    return { top: body.top - svg.top, bottom: svg.bottom - body.bottom }
  })
  await page.mouse.up()
  expect(room.top).toBeGreaterThan(3)
  expect(room.bottom).toBeGreaterThan(3)
})
