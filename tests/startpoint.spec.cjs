const { test, expect } = require("@playwright/test")

const script = `require "Wherigo"
cart = Wherigo.ZCartridge()
cart.Name = "Short walk"
cart.StartingLocation = Wherigo.ZonePoint(38.62, -90.25, 0)
function cart:OnStart()
  steps = 0
end
return cart`

async function load(page) {
  await page.locator("#id-load-loc-inp").setInputFiles({
    name: "walk.lua", mimeType: "text/plain", buffer: Buffer.from(script)
  })
  await page.locator("#id-splashscreen-play").click()
  await expect(page.locator(".player-pin")).toBeVisible()
  await expect(page.locator("#id-splashscreen-play")).not.toBeVisible()
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("webwigo-basemap", "off")
    localStorage.setItem("webwigo-debug-panel", "on")
    localStorage.setItem("webwigo-move-tip", "seen")
  })
  await page.goto("/", { waitUntil: "networkidle" })
})

const position = page => page.evaluate(() => new Promise(resolve => {
  require(["lib/m_gps"], gps => resolve({ ...gps.getPlayerLocation() }))
}))

// This cartridge has no zones. The draggable player is its only map marker.
async function onlyPlayer(page) {
  const markers = page.locator("#id-emap .leaflet-marker-pane .leaflet-marker-icon")
  await expect(markers).toHaveCount(1)
  await expect(markers).toHaveClass(/\bplayer-pin\b/)
}

// Leaflet anchors the green drop at (24, 43.6).
async function centered(page, side) {
  const [map, panel, consoleBox] = await Promise.all(
    ["#id-emap", "#emulator-panel", "#id-debug-panel"].map(s => page.locator(s).boundingBox()))
  const right = side ? panel.x : map.x + map.width
  const bottom = Math.min(consoleBox?.y ?? Infinity, side ? Infinity : panel.y, map.y + map.height)
  await expect.poll(async () => {
    const box = await page.locator(".player-pin").boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + 43.6
    return Math.max(Math.abs(x - (map.x + right) / 2), Math.abs(y - (map.y + bottom) / 2))
  }).toBeLessThan(2)
}

test("center on player uses the visible map with and without the console", async ({ page }) => {
  await load(page)
  const gps = await position(page)
  const crosshairs = page.getByLabel("Center on player", { exact: true })
  await crosshairs.click()
  await centered(page, true)
  await page.getByLabel("Resize debug panel").press("ArrowUp")
  await crosshairs.click()
  await centered(page, true)
  await page.getByLabel("Close debug panel").click()
  await crosshairs.click()
  await centered(page, true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator(".mobile-category-bar")).toBeVisible()
  await crosshairs.click()
  await centered(page, false)
  await onlyPlayer(page)
  expect(await position(page)).toEqual(gps)
})

test("a short window keeps all map controls clear of the open debug panel", async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await load(page)
  await expect(page.locator("#id-debug-panel")).toBeVisible()
  for (const selector of [".leaflet-control-zoom-in", ".leaflet-control-zoom-out", ".map-action a"]) {
    for (const control of await page.locator("#id-emap " + selector).all())
      await control.click({ trial: true })
  }
  await page.getByLabel("Center on player", { exact: true }).click()
  await centered(page, true)
  await page.locator("#start-actions").click()
  await page.locator("#center-start").click()
  await centered(page, true)
})

test("the start control centers or returns the player without a second pin or a Lua reset", async ({ page }) => {
  const flag = page.locator("#start-actions")
  await expect(flag).toBeHidden()
  await load(page)
  const start = await position(page)
  const crosshairs = page.getByLabel("Center on player", { exact: true })
  await crosshairs.click()
  await centered(page, true)
  await onlyPlayer(page)
  const prompt = page.getByLabel("Run a Lua command")
  await prompt.fill("steps = 7")
  await prompt.press("Enter")
  await page.evaluate(() => new Promise(resolve => require(["lib/m_map"], model => {
    model.setPlayerLocation({ lat: 38.622, lng: -90.247 })
    resolve()
  })))
  const away = await position(page)
  expect(away).not.toEqual(start)
  await onlyPlayer(page)
  // Record the player's screen position while the map still centers on start.
  const player = page.locator(".player-pin")
  const fromStart = await player.boundingBox()
  await crosshairs.click()
  await centered(page, true)
  expect(await player.boundingBox()).not.toEqual(fromStart)
  await flag.press("Enter")
  await expect(page.locator("#center-start")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(flag).toBeFocused()
  await flag.click()
  await page.getByRole("button", { name: /Center map on start/ }).click()
  await expect.poll(() => player.boundingBox()).toEqual(fromStart)
  expect(await position(page)).toEqual(away)
  await flag.click()
  await page.getByRole("button", { name: /Move player to start/ }).click()
  await centered(page, true)
  await onlyPlayer(page)
  expect(await position(page)).toEqual(start)
  await flag.click()
  await expect(page.locator("#move-start")).toBeDisabled()
  await page.keyboard.press("Escape")
  await prompt.fill('print("Step count " .. steps)')
  await prompt.press("Enter")
  await expect(page.locator(".debug-log")).toContainText("Step count 7")
  const pin = await page.locator(".player-pin").boundingBox()
  await page.mouse.move(pin.x + 24, pin.y + 22)
  await page.mouse.down()
  await page.mouse.move(pin.x - 60, pin.y - 60, { steps: 8 })
  await page.mouse.up()
  expect(await position(page)).not.toEqual(start)
  await onlyPlayer(page)
})

test.describe("touch map", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } })

  test("the phone can return to start using the toolbar alone", async ({ page }) => {
    await load(page)
    await expect(page.locator(".mobile-category-bar")).toBeVisible()
    const start = await position(page)
    await onlyPlayer(page)
    await page.evaluate(loc => new Promise(resolve => require(["lib/m_map"], model => {
      model.setPlayerLocation({ lat: loc.lat + .0002, lng: loc.lng })
      resolve()
    })), start)
    expect(await position(page)).not.toEqual(start)
    await onlyPlayer(page)
    await page.locator("#start-actions").tap()
    await expect(page.locator(".start-distance")).toContainText("away")
    await page.locator("#move-start").tap()
    expect(await position(page)).toEqual(start)
    await onlyPlayer(page)
  })
})

test("Lua history restores drafts, skips consecutive duplicates and clears on load", async ({ page }) => {
  await load(page)
  const field = page.getByLabel("Run a Lua command")
  const log = page.locator(".debug-log")
  const prev = page.getByRole("button", { name: "Previous command" })
  const next = page.getByRole("button", { name: "Next command" })
  for (const command of ["steps = 4", "steps = 4", "print(steps + 73)"]) {
    await field.fill(command)
    await field.press("Enter")
  }
  await expect(log.locator("li").last()).toContainText("77")
  const before = await log.locator(".debug-command").count()
  await field.fill("print(")
  await field.press("ArrowUp")
  await expect(field).toHaveValue("print(steps + 73)")
  await prev.click()
  await expect(field).toHaveValue("steps = 4")
  await expect(prev).toBeDisabled()
  await next.click()
  await field.press("ArrowDown")
  await expect(field).toHaveValue("print(")
  await expect(next).toBeDisabled()
  await expect(log.locator(".debug-command")).toHaveCount(before)
  await page.locator("#id-tab-btn-playstop").click()
  await load(page)
  await expect(prev).toBeHidden()
  await expect(field).toHaveValue("")
})

test("Map view pauses on pan, resumes at the crosshairs and respects a new overlay",async ({page})=>{
  await load(page)
  const mode=page.getByLabel("Center on player",{exact:true})
  await expect(page.locator(".map-view-mode,dialog[aria-label='Map view']")).toHaveCount(0)
  const box=await mode.boundingBox()
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2)
  await page.mouse.down()
  const dialog=page.getByRole("dialog",{name:"Map view"})
  await expect(dialog).toBeVisible()
  await page.mouse.up()
  await dialog.getByRole("button",{name:"Follow player"}).click()
  await expect(dialog).toHaveCount(0)
  await centered(page,true)
  await page.evaluate(()=>{
    const panel=document.createElement("div")
    panel.dataset.mapOverlay=""
    panel.style.cssText="position:absolute;inset:0 0 auto 0;height:100px"
    document.querySelector("#id-emap").append(panel)
  })
  await expect.poll(async()=>page.evaluate(()=>{
    const pin=document.querySelector(".player-pin").getBoundingClientRect()
    const top=document.querySelector("[data-map-overlay]").getBoundingClientRect().bottom
    const bottom=document.querySelector("#id-debug-panel").getBoundingClientRect().top
    return Math.abs(pin.top+43.6-(top+bottom)/2)
  })).toBeLessThan(2)
  await page.mouse.move(180,260)
  await page.mouse.down()
  await page.mouse.move(260,295,{steps:8})
  await page.mouse.up()
  await expect(mode).toHaveAttribute("data-camera-mode","free")
  await page.locator("[data-map-overlay]").evaluate(el=>el.remove())
  await page.getByLabel("Center on player",{exact:true}).click()
  await expect(mode).toHaveAttribute("data-camera-mode","player")
  await centered(page,true)
})
