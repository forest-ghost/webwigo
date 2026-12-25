const { test, expect } = require("@playwright/test")
const { archive, compiled, fixture } = require("./fixtures/cartridges.cjs")

test.describe.configure({ timeout: 60000 })

async function open(page, baseURL) {
  const paths = []
  await page.addInitScript(() => {
    localStorage.setItem("webwigo-basemap", "off")
    window.loadBytes = []
    window.engineActions = []
    window.engineOptions = []
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function(message, ...rest) {
      if (message?.args) window.engineActions.push(message.args[0])
      if (message?.args?.[0] === "load") {
        window.loadBytes.push(Array.from(message.args[1]))
        window.engineOptions.push(message.args[6])
      }
      return send.call(this, message, ...rest)
    }
  })
  await page.route("**/*", route => {
    if (!route.request().url().startsWith(baseURL)) return route.abort()
    paths.push(new URL(route.request().url()).pathname)
    return route.continue()
  })
  await page.goto("/", { waitUntil: "networkidle" })
  return paths
}

async function choose(page, name, buffer) {
  const chooser = page.waitForEvent("filechooser")
  await page.locator("#id-start-choose").click()
  await (await chooser).setFiles({ name, buffer, mimeType: "application/octet-stream" })
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
}

const play = page => page.locator("#id-splashscreen-play")
const message = page => page.locator("#id-messagebox")

for (const extension of ["lua", "gwz", "gwc"]) {
  test("normal WebWigo runs the original ." + extension + " bytes in one Engine worker", async ({ page, baseURL }) => {
    const paths = await open(page, baseURL)
    const buffer = extension === "gwc" ? compiled(fixture("media-64.luac"), {type: 17, bytes: Buffer.alloc(0)}) :
      extension === "gwz" ? await archive({ "cartridge.lua": fixture("gameplay.lua") }) : fixture("gameplay.lua")
    await choose(page, "walk." + extension, buffer)
    expect(page.workers()).toHaveLength(0)
    expect(paths.some(p => p.startsWith("/engine/"))).toBe(false)
    await play(page).click()
    await expect(message(page)).toContainText(extension === "gwc" ? "Audio requested" : "Choose a test", {timeout: 30000})
    expect(await page.evaluate(() => window.loadBytes)).toEqual([Array.from(buffer)])
    expect(await page.evaluate(() => window.engineOptions)).toEqual([
      extension === "gwc" ? "replace,map" : "replace,map,builder"
    ])
    if (extension === "gwc") {
      await expect(page.locator("#id-tab-btn-hidden-zones")).toBeDisabled()
      const exposed = await page.evaluate(() => new Promise(resolve => {
        window.require(["lib/m_rdr"], reader => {
          const file = reader.getReader()
          resolve([file.canSeeHiddenZones(), file.canSeeCode(), file.canSeeMedias()])
        })
      }))
      expect(exposed).toEqual([false, false, false])
    }
    expect(page.url().split("#")[0]).toBe(baseURL)
    expect(page.workers().map(w => new URL(w.url()).pathname)).toEqual(["/engine/js/foundation-worker.mjs"])
    expect(paths.filter(p => p.startsWith("/engine/") && !p.startsWith("/engine/_framework/") &&
      !p.startsWith("/engine/js/foundation-"))).toEqual([])
    expect(paths).not.toContain("/js/lib/lua-worker.js")
    expect(paths).not.toContain("/js/lib/lua.vm.js")
    await page.locator("#id-tab-btn-playstop").click()
    await expect(play(page)).toBeVisible()
    await expect(message(page)).toHaveCount(0)
    await expect.poll(() => page.workers().length).toBe(0)
  })
}

test("Engine import failure can be retried without selecting the cartridge again", async ({ page, baseURL }) => {
  await open(page, baseURL)
  await page.route("**/engine/js/foundation-session.mjs", route => route.fulfill({status:503}), {times:1})
  await choose(page, "walk.lua", fixture("gameplay.lua"))
  await play(page).click()
  await expect(page.locator("#id-emul")).toContainText("Could not load Wherigo Engine")
  await page.locator("#id-lua-notice-ok").click()
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test", {timeout:30000})
})

test("Stop during boot cancels that run and replay starts a fresh worker", async ({ page, baseURL }) => {
  await open(page, baseURL)
  await choose(page, "walk.lua", fixture("gameplay.lua"))
  const started = page.waitForEvent("worker")
  await play(page).click()
  const worker = await started
  const closed = worker.waitForEvent("close")
  await page.locator("#id-tab-btn-playstop").click()
  await closed
  await expect(play(page)).toBeVisible()
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test", {timeout:30000})
  await message(page).getByRole("button", {name:"Gameplay"}).click()
  await expect(message(page)).toContainText("Open the task")
  expect(page.workers()).toHaveLength(1)
})

test("GWZ modules supply calculated metadata, local images and original choices", async ({ page, baseURL }) => {
  await open(page, baseURL)
  const script = [
    'local W = require "Wherigo"',
    'local cart = W.ZCartridge()',
    'cart.Name = "Calculated" .. " title"',
    'cart.StartingLocation = W.ZonePoint(2+1, 5+1, 0)',
    'local art = W.ZMedia(cart)',
    'art.Name = "Walk sign"',
    'art.Resources = {{Filename="image.png"}}',
    'local question = W.ZInput(cart)',
    'question.InputType = "MultipleChoice"',
    'question.Text = "Which one?"',
    'question.Choices = {"Fish &amp; chips","Pizza"}',
    'function question:OnGetInput(answer)',
    '  W.MessageBox{Text=answer == "Fish &amp; chips" and "Matched" or "Changed"}',
    'end',
    'function cart:OnStart()',
    '  W.MessageBox{Text="Picture", Media=art, Callback=function() W.GetInput(question) end}',
    'end',
    'return cart',
  ].join("\n")
  const bytes = await archive({
    "demo/cartridge.lua": 'return require("lib.game")',
    "demo/lib/game.lua": script,
    "demo/Image.PNG": fixture("../../img/webwigo-app-192.png"),
  })
  await choose(page, "nested.gwz", bytes)
  await play(page).click()
  await expect(message(page)).toContainText("Picture", {timeout:30000})
  await expect(page.getByRole("dialog", { name:"Calculated title" })).toBeVisible()
  const pin = await page.evaluate(() => new Promise(resolve => {
    window.require(["lib/m_gps"], gps => resolve({ ...gps.getPlayerLocation() }))
  }))
  expect(pin).toEqual({lat:3,lng:6})
  const image = message(page).locator("img").first()
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBe(192)
  await expect(image).toHaveAttribute("alt", "Walk sign")
  const url = await image.getAttribute("src")
  expect(url).toMatch(/^blob:/)
  await message(page).getByRole("button").click()
  await page.getByRole("button",{name:"Fish & chips"}).click()
  await expect(message(page)).toContainText("Matched")
  await page.locator("#id-tab-btn-playstop").click()
  await expect(play(page)).toBeVisible()
  expect(await page.evaluate(src => fetch(src).then(() => true, () => false),url)).toBe(false)
})

test("touch Play, Stop and replay retain the chosen file and clear old replies", async ({ browser, baseURL }) => {
  const page = await browser.newPage({viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce"})
  try {
    await open(page,baseURL)
    await choose(page,"game.lua",fixture("gameplay.lua"))
    await play(page).tap()
    await expect(message(page)).toContainText("Choose a test", {timeout:30000})
    await message(page).getByRole("button",{name:"Timer"}).tap()
    await expect(message(page)).toContainText("Restart countdown")
    await message(page).getByRole("button").tap()
    await page.locator("#id-tab-btn-playstop").tap()
    await expect(play(page)).toBeVisible()
    await play(page).tap()
    await expect(message(page)).toContainText("Choose a test",{timeout:30000})
    await page.waitForTimeout(2300)
    await expect(message(page)).toContainText("Choose a test")
    expect(page.workers()).toHaveLength(1)
  } finally {
    await page.close()
  }
})

test("a requested off-list detail can run its command without joining the lists", async ({page, baseURL}) => {
  await open(page, baseURL)
  const buffer = Buffer.from([
    'local c = Wherigo.ZCartridge()',
    'local note = Wherigo.ZItem(c)',
    'note.Visible = false',
    'note.Name = "Sealed envelope"',
    'note.Description = "For one visit only"',
    'note.Commands = {Read = Wherigo.ZCommand{Text="Unseal", Enabled=true}}',
    'function note:OnRead() Wherigo.ShowScreen(Wherigo.MAINSCREEN) end',
    'function c:OnStart() Wherigo.ShowScreen(Wherigo.DETAILSCREEN, note) end',
    'return c',
  ].join("\n"))
  await choose(page, "letter.lua", buffer)
  await play(page).click()
  await expect(page.locator("#id-detailscreen")).toContainText("For one visit only", {timeout:30000})
  await page.getByRole("button", {name:"Unseal"}).click()
  await expect(page.locator("#id-detailscreen")).toHaveCount(0)
  await expect(page.locator("#id-mainscreen")).toBeVisible()
  await expect(page.locator("#id-mainscreen")).not.toContainText("Sealed envelope")
})

test("a broken archive leaves the chooser ready for a working file", async ({page, baseURL}) => {
  await open(page, baseURL)
  const chooser = page.waitForEvent("filechooser")
  await page.locator("#id-start-choose").click()
  await (await chooser).setFiles({name:"broken.gwz", mimeType:"application/zip", buffer:Buffer.from("PK\x03\x04")})
  await expect(page.locator("#id-load-err-msg")).toContainText("could not be opened as a ZIP archive")
  expect(page.workers()).toHaveLength(0)
  await page.locator("#id-load-loc-inp").setInputFiles({
    name:"working.lua", mimeType:"text/plain", buffer:fixture("gameplay.lua")
  })
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test", {timeout:30000})
})

test("Stop can interrupt a stuck OnStart and a different cartridge can play", async ({page, baseURL}) => {
  await open(page,baseURL)
  await choose(page, "stuck.lua", Buffer.from([
    'local c = Wherigo.ZCartridge()',
    'function c:OnStart() while true do end end',
    'return c',
  ].join("\n")))
  const created = page.waitForEvent("worker")
  await play(page).click()
  const worker = await created
  await page.waitForFunction(() => window.engineActions.includes("start"), null, {timeout:30000})
  // A non-returning Lua call cannot flush a log. Stop must terminate the worker.
  await page.waitForTimeout(300)
  const closed = worker.waitForEvent("close")
  await page.locator("#id-tab-btn-playstop").click()
  await closed
  await expect(play(page)).toBeVisible()
  await page.locator("#id-load-loc-inp").setInputFiles({
    name:"working.lua", mimeType:"text/plain", buffer:fixture("gameplay.lua")
  })
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test", {timeout:30000})
  expect(page.workers()).toHaveLength(1)
})

test("builder logs and module traces are local and evaluation errors are recoverable", async ({page, baseURL}) => {
  await open(page, baseURL)
  await page.locator("#id-builder-tools").click()
  await page.getByRole("button", {name:"Debug panel"}).click()
  const buffer = await archive({
    "cartridge.lua": [
      'local c = Wherigo.ZCartridge()',
      'print("during load")',
      'function c:OnStart() require("lib.helper").start() end',
      'return c',
    ].join("\n"),
    "lib/helper.lua": 'return {start = function() print("running helper") end}',
  })
  await choose(page,"logs.gwz",buffer)
  const log = page.locator(".debug-log")
  await expect(log).not.toContainText("during load")
  await play(page).click()
  await expect(log).toContainText("during load",{timeout:30000})
  await expect(log).toContainText("running helper")
  await expect(log).toContainText("lib/helper.lua:1")
  const field = page.getByLabel("Run a Lua command")
  for (const command of ["error('deliberate')", "print(21 * 2)"]) {
    await field.fill(command)
    await field.press("Enter")
  }
  await expect(log.locator(".debug-error").first()).toContainText("deliberate")
  await expect(log).toContainText("42")
  expect(page.workers()).toHaveLength(1)
})

test("URL-loaded source never requests local builder access", async ({page, baseURL}) => {
  await open(page, baseURL)
  await page.goto("/?cart_url=/tests/fixtures/gameplay.lua&cart_type=lua&builder=1")
  await expect(play(page)).toBeVisible({timeout:10000})
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test", {timeout:30000})
  expect(await page.evaluate(() => window.engineOptions)).toEqual(["replace,map"])
  await expect(page.locator("#id-tab-btn-hidden-zones")).toBeDisabled()
  expect(await page.evaluate(() => window.engineActions.filter(a => a.startsWith("builder-")))).toEqual([])
})

test("loading and text input wait for the Engine and only submit a prompt once", async ({page, baseURL}) => {
  await open(page, baseURL)
  await page.setViewportSize({width:390, height:760})
  const script = fixture("gameplay.lua").toString().split("function cart:OnStart()")[0]
  await choose(page, "input.lua", Buffer.from(script + "function cart:OnStart() Wherigo.GetInput(input) end\nreturn cart"))
  await page.evaluate(() => {
    const send = Worker.prototype.postMessage
    Worker.prototype.postMessage = function(message, ...rest) {
      if (!["start","answer"].includes(message?.args?.[0])) return send.call(this,message,...rest)
      window.releaseAction = () => {
        delete window.releaseAction
        send.call(this,message,...rest)
      }
    }
  })
  const paused = () => page.waitForFunction(() => typeof window.releaseAction === "function")
  const resume = () => page.evaluate(() => window.releaseAction())
  const categories = page.getByRole("navigation", {name:"Cartridge categories"})
  await play(page).click()
  await paused()
  await expect(page.getByRole("button", {name:"Loading"})).toBeVisible()
  await expect(categories).toBeHidden()
  await resume()
  const input = page.locator("#id-getinput-value")
  await expect(input).toBeFocused()
  await expect(categories).toBeHidden()
  await input.fill('I said "hello"')
  await page.locator("#id-getinput-submit").click()
  await paused()
  await page.locator("#id-getinput-submit").click()
  await expect(input).toBeVisible()
  await expect(categories).toBeHidden()
  await resume()
  await expect(page.getByRole("button", {name:"Fish & chips"})).toBeFocused()
  await expect(categories).toBeHidden()
  expect(await page.evaluate(() => window.engineActions.filter(a => a === "answer"))).toHaveLength(1)
})

test("a stationary player gets updated locations without extra GPS fixes", async ({page, baseURL}) => {
  await open(page, baseURL)
  await page.setViewportSize({width: 390, height: 760})
  const zone = fixture("gameplay.lua").toString().split("local task =")[0]
  const source = zone + [
    'zone.DistanceRange = Wherigo.Distance(-1, "m")',
    'local nextZone = Wherigo.Zone(cart)',
    'nextZone.Name = "Next zone"',
    'nextZone.Active = false',
    'nextZone.Visible = true',
    'nextZone.OriginalPoint = zone.OriginalPoint',
    'nextZone.Points = zone.Points',
    'nextZone.DistanceRange = Wherigo.Distance(-1, "m")',
    'local timer = Wherigo.ZTimer(cart)',
    'timer.Type = "Countdown"',
    'timer.Duration = 6',
    'function timer:OnTick()',
    '  Wherigo.MessageBox{Text = "Continue route", Callback = function()',
    '    zone.Visible = false',
    '    nextZone.Active = true',
    '  end}',
    'end',
    'function cart:OnStart() timer:Start() end',
    'return cart',
  ].join("\n")
  await choose(page, "route.lua", Buffer.from(source))
  await play(page).click()
  const locations = page.getByRole("navigation", {name:"Cartridge categories"}).getByRole("button", {name:"Locations"})
  await locations.click({timeout:30000})
  const list = page.locator("#id-listscreen-items")
  await expect(list).toContainText("Test zone")
  await expect(list).not.toContainText("Next zone")
  const fixes = () => page.evaluate(() => window.engineActions.filter(a => a === "gps").length)
  const pin = () => page.evaluate(() => new Promise(done => {
    window.require(["lib/m_gps"], gps => done({...gps.getPlayerLocation()}))
  }))
  const start = await pin()
  await expect(message(page)).toContainText("Continue route", {timeout:10000})
  const before = await fixes()
  // One opening fix and four accuracy improvements, then only catalog polling.
  expect(before).toBe(5)
  await message(page).getByRole("button", {name:"OK"}).click()
  await expect(list).toContainText("Next zone")
  await expect(list).not.toContainText("Test zone")
  expect(await pin()).toEqual(start)
  expect(await fixes()).toEqual(before)
})

test("local archive and source viewers work before Play, with compiled viewers disabled", async ({page,baseURL}) => {
  await open(page,baseURL)
  await choose(page,"demo.gwz",await archive({
    "cartridge.lua":fixture("gameplay.lua"), "lib/helper.lua":"return {}",
    "image.png":fixture("../../img/webwigo-app-192.png"),
  }))
  const files = page.locator("#id-tab-btn-data")
  const code = page.locator("#id-tab-btn-code")
  await page.locator("#id-builder-tools").click()
  await files.click()
  await expect(page.locator("#id-data")).toContainText("lib/helper.lua")
  await expect(page.locator("#id-data")).toContainText("image.png")
  await page.getByRole("link",{name:"Back to Map",exact:true}).click()
  await page.locator("#id-builder-tools").click()
  await code.click()
  await expect(page.locator("#id-code")).toContainText("Synthetic gameplay fixture")
  await page.getByRole("link",{name:"Back to Map",exact:true}).click()
  expect(page.workers()).toHaveLength(0)
  await page.locator("#id-load-loc-inp").setInputFiles({
    name:"compiled.gwc", mimeType:"application/octet-stream", buffer:compiled(),
  })
  await expect(files).toBeDisabled()
  await expect(code).toBeDisabled()
  await expect(page.locator("#id-code")).toBeEmpty()
  await expect(page.locator("#id-data")).toBeEmpty()
})

test("cartridges see the WebWigo device identity at initialization and Start", async ({page,baseURL}) => {
  await open(page,baseURL)
  const source = [
    'local function device() return Env.DeviceID .. "/" .. Env.Device .. "/" .. Env.Platform end',
    'local first = device()',
    'local c = Wherigo.ZCartridge()',
    'function c:OnStart() Wherigo.MessageBox{Text = first .. " then " .. device()} end',
    'return c',
  ].join("\n")
  await choose(page,"identity.lua",Buffer.from(source))
  await play(page).click()
  const name = "webwigo/browser/emscripten"
  await expect(message(page)).toContainText(name + " then " + name,{timeout:30000})
})

test("choosing a file during startup waits for Play to fetch the Engine", async ({page, baseURL}) => {
  const paths = await open(page,baseURL)
  let release
  const held = new Promise(done => { release = done })
  await page.route("**/js/app/app1.js*", async route => { await held; await route.continue() })
  await page.goto("/")
  try {
    const status = page.locator("#id-player-status")
    await expect(status).toContainText("Loading WebWigo")
    const picker = page.waitForEvent("filechooser")
    await page.locator("#id-start-choose").click()
    await (await picker).setFiles({name:"early.lua", mimeType:"text/plain", buffer:fixture("gameplay.lua")})
    await expect(status).toContainText("early.lua opens when it is ready")
  } finally {
    release()
  }
  await expect(play(page)).toBeVisible()
  await expect(page.locator("#id-start-card")).toBeHidden()
  await expect(page.locator("#id-player-status")).toBeHidden()
  expect(paths.some(p => p.startsWith("/engine/"))).toBe(false)
  expect(paths).not.toContain("/js/lib/lua.vm.js")
  await play(page).click()
  await expect(message(page)).toContainText("Choose a test",{timeout:30000})
  expect(page.workers()).toHaveLength(1)
  expect(paths).not.toContain("/js/lib/lua.vm.js")
})
