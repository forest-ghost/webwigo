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

// Leaflet anchors the green drop at (24, 43.6) and the flag at (17, 41).
async function centered(page, selector, side) {
  const [map, panel, consoleBox] = await Promise.all(
    ["#id-emap", "#emulator-panel", "#id-debug-panel"].map(s => page.locator(s).boundingBox()))
  const right = side ? panel.x : map.x + map.width
  const bottom = Math.min(consoleBox?.y ?? Infinity, side ? Infinity : panel.y, map.y + map.height)
  await expect.poll(async () => {
    const box = await page.locator(selector).boundingBox()
    const x = box.x + box.width / 2
    const y = box.y + (selector === ".player-pin" ? 43.6 : 41)
    return Math.max(Math.abs(x - (map.x + right) / 2), Math.abs(y - (map.y + bottom) / 2))
  }).toBeLessThan(2)
}

test("center on player uses the visible map with and without the console", async ({ page }) => {
  await load(page)
  const gps = await position(page)
  const crosshairs = page.getByLabel("Center on player", { exact: true })
  await crosshairs.click()
  await centered(page, ".player-pin", true)
  await page.getByLabel("Resize debug panel").press("ArrowUp")
  await crosshairs.click()
  await centered(page, ".player-pin", true)
  await page.getByLabel("Close debug panel").click()
  await crosshairs.click()
  await centered(page, ".player-pin", true)
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(page.locator(".mobile-category-bar")).toBeVisible()
  await crosshairs.click()
  await centered(page, ".player-pin", false)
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
  await centered(page, ".player-pin", true)
  await page.locator("#start-actions").click()
  await page.locator("#center-start").click()
  await centered(page, ".start-flag", true)
})

test("a flag can center the map or move the player without resetting Lua", async ({ page }) => {
  const flag = page.locator("#start-actions")
  await expect(flag).toBeHidden()
  await load(page)
  const start = await position(page)
  const prompt = page.getByLabel("Run a Lua command")
  await prompt.fill("steps = 7")
  await prompt.press("Enter")
  await page.evaluate(() => new Promise(resolve => require(["lib/m_map"], model => {
    model.setPlayerLocation({ lat: 38.622, lng: -90.247 })
    resolve()
  })))
  const away = await position(page)
  expect(away).not.toEqual(start)
  await flag.press("Enter")
  await expect(page.locator("#center-start")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(flag).toBeFocused()
  await flag.click()
  await page.getByRole("button", { name: /Center map on start/ }).click()
  await centered(page, ".start-flag", true)
  expect(await position(page)).toEqual(away)
  await flag.click()
  await page.getByRole("button", { name: /Move player to start/ }).click()
  await centered(page, ".player-pin", true)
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
