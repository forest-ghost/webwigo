const { test, expect } = require("@playwright/test")
const { archive, compiled, fixture } = require("./fixtures/cartridges.cjs")

const source = [
  'local wig = require("Wherigo")',
  '-- Ignore fake = Wherigo.ZCartridge() in comments.',
  'local cart = wig.ZCartridge()',
  "cart.Name = 'Fixture \\'title\\''",
  'cart.Description = [=[',
  'A multiline description.',
  ']=]',
  'cart.StartingLocation = wig.ZonePoint(',
  '  -0.05, 0.04, 0',
  ')',
  'function cart:OnStart()',
  '  wig.MessageBox{Text = "Cartridge started"}',
  'end',
  'return cart',
].join("\n")
const popup = page => page.locator("#id-messagebox")
const play = page => page.getByRole("button", { name: "Play", exact: true })

test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", route =>
    route.request().url().startsWith(baseURL) ? route.continue() : route.abort()
  )
  await page.goto("/", { waitUntil: "networkidle" })
})

async function select(page, name, buffer) {
  const panel = page.locator("#id-tab-load-toaster")
  if (!(await panel.isVisible()))
    await page.getByRole("button", { name: "Load cartridge", exact: true }).click()
  await page.locator("#id-load-loc-inp").setInputFiles({
    name, buffer: Buffer.from(buffer), mimeType: "application/octet-stream",
  })
}

async function open(page, name, buffer) {
  await select(page, name, buffer)
  await expect(page.locator("#id-tab-load-toaster")).toBeHidden()
  await expect(play(page)).toBeVisible()
}

test("aliased Lua, quoted and long metadata, and multiline starting position", async ({ page }) => {
  await open(page, "aliased.lua", source)
  await expect(page.locator("#id-splashscreen")).toContainText("Fixture 'title'")
  await expect(page.locator("#id-splashscreen")).toContainText("A multiline description.")
  await expect(page.locator("#id-latitude")).toHaveText("S00° 03.000")
  await play(page).click()
  await expect(popup(page)).toContainText("Cartridge started")
})

test("uses the GWZ entry point and loads a bundled Lua module", async ({ page }) => {
  const cartridge = source
    .replace('local cart = wig.ZCartridge()', 'local helper = require("lib.helper")\nlocal cart = wig.ZCartridge()')
    .replace('"Cartridge started"', 'helper.message')
  await open(page, "package.gwz", await archive({
    "project/cartridge.lua": cartridge,
    "project/lib/helper.lua": 'return { message = "Bundled module loaded" }',
    "unrelated.lua": "return {}",
  }))
  await play(page).click()
  await expect(popup(page)).toContainText("Bundled module loaded")

  await open(page, "another.lua", cartridge)
  await play(page).click()
  await expect(page.locator("#id-emul")).toContainText("module 'lib.helper' not found")
  await expect(page.locator("#id-emul")).toContainText("put them together in a GWZ archive")
})

test("gives actionable errors for source-less and ambiguous GWZ files", async ({ page }) => {
  await select(page, "missing.gwz", await archive({ "notes.txt": "Fixture" }))
  const error = page.locator("#id-load-err-msg")
  await expect(error).toBeVisible()
  await expect(error).toHaveText("This GWZ does not contain a Lua source file.")
  await select(page, "multiple.gwz", await archive({ "one.lua": source, "two.lua": source }))
  await expect(error).toHaveText(/more than one cartridge source/)
  await open(page, "valid.lua", source)
})

test("plays GWC bytecode compiled with eight-byte Lua string lengths", async ({ page }) => {
  await open(page, "compiled-64.gwc", compiled(fixture("media-64.luac")))
  await play(page).click()
  await expect(popup(page)).toContainText("Audio requested")
})

for (const extension of ["gwc", "gwz"]) {
  test("plays local Garmin tones from " + extension.toUpperCase(), async ({ page }) => {
    const tone = Buffer.alloc(12)
    tone.writeUInt16LE(440, 2)
    tone.writeUInt16LE(150, 4)
    tone.writeUInt16LE(1, 6)
    tone.writeUInt16LE(100, 10)
    const bytes = extension === "gwc"
      ? compiled(fixture("media.luac"), { type: 19, bytes: tone })
      : await archive({
        "cartridge.lua": fixture("media.lua").toString().replaceAll("wav", "fdl"),
        "beep.fdl": tone,
      })
    await page.evaluate(() => {
      const playMedia = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function() {
        window.testTone = this
        return playMedia.call(this)
      }
    })
    await open(page, "tone." + extension, bytes)
    await play(page).click()
    await expect(popup(page)).toContainText("Audio requested")
    await page.waitForFunction(() => Number.isFinite(window.testTone?.duration))
    const speaker = page.locator("#id-webwigo-audio-toggle")
    if (await speaker.getAttribute("title") === "Enable cartridge sound") {
      await page.getByRole("button", { name: "Settings", exact: true }).click()
      await speaker.click()
    }
    await page.waitForFunction(() => window.testTone?.ended)
    const duration = await page.evaluate(() => window.testTone.duration)
    expect(duration).toBeCloseTo(0.25, 2)
  })
}

test("initial inventory and commands added directly to a Commands table work", async ({ page }) => {
  const cartridge = source.replace('function cart:OnStart()', [
    'local tool = wig.ZItem(cart)',
    'tool.Name = "Test tool"',
    'tool.Visible = true',
    'tool:MoveTo(Player)',
    'local token = wig.ZItem(cart)',
    'token.Name = "Test token"',
    'token.Visible = true',
    'token:MoveTo(Player)',
    'tool.Commands.Use = wig.ZCommand{Text = "Use tool", CmdWith = true, Enabled = true, MakeReciprocal = true}',
    'tool.Commands.Use.WorksWithAll = false',
    'tool.Commands.Use.WorksWithList = {token}',
    'function tool:OnUse(target)',
    '  wig.MessageBox{Text = target == token and "Target received" or "Wrong target"}',
    'end',
    'function cart:OnStart()',
  ].join("\n"))
  await open(page, "initial-inventory.lua", cartridge)
  await play(page).click()
  await expect(popup(page)).toContainText("Cartridge started")
  await popup(page).getByRole("button").click()
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen").getByRole("button", { name: "Test tool" }).click()
  await page.getByRole("button", { name: "Use tool" }).click()
  await page.locator("#id-detailscreen-items").getByRole("button", { name: "Test token" }).click()
  await expect(popup(page)).toContainText("Target received")
})

test("uses the map marker as a missing cartridge start location", async ({ page }) => {
  const cartridge = source
    .replace(/cart\.StartingLocation = wig\.ZonePoint\([\s\S]*?\)\n/, "")
    .replace('"Cartridge started"', 'cart.StartingLocation.latitude == 0.25 and "Map start used" or "Wrong start"')
  await open(page, "no-start.lua", cartridge)
  await page.evaluate(() => new Promise(resolve => {
    window.require(["lib/m_map"], map => {
      map.setPlayerLocation({ lat: 0.25, lng: 0.35 })
      resolve()
    })
  }))
  await play(page).click()
  await expect(popup(page)).toContainText("Map start used")
})

test("a new message or input replaces the open one, and only the last one's callback runs", async ({ page }) => {
  // Real players show one message at a time: a new one takes the place of
  // the one still open, whose callback then never runs.
  const actions = [
    'local input = wig.ZInput(cart)',
    'input.Text = "Enter a reply"',
    'input.InputType = "Text"',
    'function input:OnGetInput(value)',
    '  wig.MessageBox{Text = value == "Reply" and "Input callback ran" or "Wrong answer",',
    '    Callback = function() wig.MessageBox{Text = cart.Name} end}',
    'end',
    'wig.ShowStatusText("Synthetic status")',
    'wig.MessageBox{Text = "First message", Callback = function() cart.Name = "First callback ran" end}',
    'wig.GetInput(input)',
    'wig.MessageBox{Text = "Third message", Callback = function() wig.GetInput(input) end}',
  ]
  const cartridge = source.replace('wig.MessageBox{Text = "Cartridge started"}', actions.join("\n"))
  await open(page, "popups.lua", cartridge)
  await play(page).click()
  await expect(page.locator("#id-emul-status")).toHaveText("Synthetic status")
  await expect(popup(page)).toContainText("Third message")
  await expect(page.locator("#id-getinput")).toHaveCount(0)
  // A double click answers the message once.
  await popup(page).getByRole("button").evaluate(element => {
    element.click()
    element.click()
  })
  await expect(page.locator("#id-getinput")).toContainText("Enter a reply")
  await expect(popup(page)).toHaveCount(0)
  await page.locator("#id-getinput-value").fill("Reply")
  await page.locator("#id-getinput-submit").click()
  await expect(popup(page)).toContainText("Input callback ran")
  await popup(page).getByRole("button").click()
  // The first message was replaced before anyone answered it.
  await expect(popup(page)).toContainText("Fixture 'title'")
  await popup(page).getByRole("button").click()
  await expect(popup(page)).toHaveCount(0)
  await page.getByRole("button", { name: "Stop cartridge" }).click()
  await expect(page.locator("#id-emul-status")).toBeHidden()
})

test("entering a zone while another zone's message is still open shows the new message", async ({ page }) => {
  await open(page, "two-zones.lua", [
    'require "Wherigo"',
    "local cart = Wherigo.ZCartridge()",
    "cart.Name = 'Two zones'",
    "cart.StartingLocation = Wherigo.ZonePoint(-0.001, 0.0002, 0)",
    "local log = {}",
    "local function box(name, lat)",
    "  local zone = Wherigo.Zone(cart)",
    "  zone.Name = name",
    "  zone.Active = true",
    "  zone.Visible = true",
    "  zone.OriginalPoint = Wherigo.ZonePoint(lat + 0.00005, 0.0002, 0)",
    "  zone.Points = {",
    "    Wherigo.ZonePoint(lat, 0, 0), Wherigo.ZonePoint(lat, 0.0004, 0),",
    "    Wherigo.ZonePoint(lat + 0.0001, 0.0004, 0), Wherigo.ZonePoint(lat + 0.0001, 0, 0)",
    "  }",
    "  function zone:OnEnter()",
    "    log[#log+1] = 'enter ' .. name",
    "    Wherigo.MessageBox{Text = 'Entered ' .. name, Callback = function()",
    "      log[#log+1] = 'read ' .. name",
    "      Wherigo.MessageBox{Text = 'More about ' .. name, Callback = function()",
    "        Wherigo.MessageBox{Text = table.concat(log, ', ')}",
    "      end}",
    "    end}",
    "  end",
    "  function zone:OnExit() log[#log+1] = 'exit ' .. name end",
    "end",
    "box('North', 0.001)",
    "box('South', 0)",
    "return cart",
  ].join("\n"))
  await play(page).click()
  await expect(page.locator("#id-tab-btn-playstop")).toHaveAttribute("aria-label", "Stop cartridge")
  await page.waitForTimeout(500)
  const walk = position => page.evaluate(position => new Promise(resolve => {
    window.require(["lib/m_map"], map => {
      map.setPlayerLocation(position)
      resolve()
    })
  }), position)
  await walk({ lat: 0.00005, lng: 0.0002 })
  await expect(popup(page)).toContainText("Entered South")

  // South's message is left open. North's takes its place and names its zone.
  await walk({ lat: 0.00105, lng: 0.0002 })
  await expect(popup(page)).toContainText("Entered North")
  await expect(popup(page)).not.toContainText("South")
  await expect(popup(page)).toHaveCount(1)

  // North's messages follow each other and its callbacks run. South's
  // callback and second message are gone with the message it replaced.
  await popup(page).getByRole("button").click()
  await expect(popup(page)).toContainText("More about North")
  await popup(page).getByRole("button").click()
  await expect(popup(page)).toContainText("enter South, enter North, exit South, read North")
  await popup(page).getByRole("button").click()
  await expect(popup(page)).toHaveCount(0)
})

for (const [phase, failure] of [
  ["startup", 'error("Fixture failure")'],
  ["callback", 'wig.MessageBox{Text = "Ready", Callback = function() error("Fixture failure") end}'],
]) {
  test(phase + " errors stop the run, hide the toolbar Stop and allow retry", async ({ page }) => {
    const cartridge = source.replace('wig.MessageBox{Text = "Cartridge started"}', failure)
    await open(page, "failure.lua", cartridge)
    await play(page).click()
    if (phase === "callback")
      await popup(page).getByRole("button").click()
    await expect(page.locator("#id-emul")).toContainText("Fixture failure")
    await expect(page.locator("#id-tab-btn-playstop")).toBeHidden()
    await page.locator("#id-lua-notice-ok").click()
    await expect(play(page)).toBeVisible()
    await open(page, "valid.lua", source)
    await play(page).click()
    await expect(popup(page)).toContainText("Cartridge started")
  })
}

test("a zone's proximity fires on the way in, before OnEnter, not only on the way out", async ({ page }) => {
  // A 44 m wide, 11 m deep zone: walking up to the middle of its south edge
  // comes within 8 m of the edge while every corner is still over 20 m away.
  await open(page, "proximity.lua", [
    'require "Wherigo"',
    "local cart = Wherigo.ZCartridge()",
    "cart.Name = 'Proximity'",
    "cart.StartingLocation = Wherigo.ZonePoint(-0.0003, 0.0002, 0)",
    "local zone = Wherigo.Zone(cart)",
    "zone.Name = 'Wide zone'",
    "zone.Active = true",
    "zone.Visible = true",
    "zone.ProximityRange = Wherigo.Distance(8, 'm')",
    "zone.DistanceRange = Wherigo.Distance(-1, 'm')",
    "zone.OriginalPoint = Wherigo.ZonePoint(0.00005, 0.0002, 0)",
    "zone.Points = {",
    "  Wherigo.ZonePoint(0, 0, 0), Wherigo.ZonePoint(0, 0.0004, 0),",
    "  Wherigo.ZonePoint(0.0001, 0.0004, 0), Wherigo.ZonePoint(0.0001, 0, 0)",
    "}",
    "function zone:OnProximity() Wherigo.MessageBox{Text = 'Approaching the zone'} end",
    "function zone:OnEnter() Wherigo.MessageBox{Text = 'Entered the zone'} end",
    "function zone:OnExit() Wherigo.MessageBox{Text = 'Left the zone'} end",
    "return cart",
  ].join("\n"))
  await play(page).click()
  const walk = position => page.evaluate(position => new Promise(resolve => {
    window.require(["lib/m_map"], map => {
      map.setPlayerLocation(position)
      resolve()
    })
  }), position)
  // A pin moved while Play is still loading is ignored, not sent to an engine
  // that cannot take it yet (that used to stop the cartridge with an error).
  await walk({ lat: -0.0003, lng: 0.0002 })
  await expect(page.locator("#id-tab-btn-playstop")).toHaveAttribute("aria-label", "Stop cartridge")
  await walk({ lat: -0.0003, lng: 0.0002 })
  await page.waitForTimeout(300)
  await expect(popup(page)).toBeHidden()

  // 5.6 m short of the edge: in range, not yet inside.
  await walk({ lat: -0.00005, lng: 0.0002 })
  await expect(popup(page)).toContainText("Approaching the zone")
  await popup(page).getByRole("button", { name: "Ok" }).click()
  await expect(popup(page)).toBeHidden()

  await walk({ lat: 0.00005, lng: 0.0002 })
  await expect(popup(page)).toContainText("Entered the zone")
  await popup(page).getByRole("button", { name: "Ok" }).click()

  // Stepping back out lands in the proximity ring again.
  await walk({ lat: -0.00005, lng: 0.0002 })
  // OnExit's message is replaced at once by OnProximity's, as on a player.
  await expect(popup(page)).toContainText("Approaching the zone")
  await popup(page).getByRole("button", { name: "Ok" }).click()
  await expect(popup(page)).toHaveCount(0)
})

test("Locations rows show the distance and an arrow that turns toward the zone as the player moves", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("webwigo-distance-units", "metric"))
  await page.reload({ waitUntil: "networkidle" })
  await open(page, "arrow.lua", [
    'require "Wherigo"',
    "local cart = Wherigo.ZCartridge()",
    "cart.Name = 'Arrow'",
    "cart.StartingLocation = Wherigo.ZonePoint(-0.0003, 0.0002, 0)",
    "local zone = Wherigo.Zone(cart)",
    "zone.Name = 'Wide zone'",
    "zone.Active = true",
    "zone.Visible = true",
    "zone.ProximityRange = Wherigo.Distance(8, 'm')",
    "zone.DistanceRange = Wherigo.Distance(-1, 'm')",
    "zone.OriginalPoint = Wherigo.ZonePoint(0.00005, 0.0002, 0)",
    "zone.Points = {",
    "  Wherigo.ZonePoint(0, 0, 0), Wherigo.ZonePoint(0, 0.0004, 0),",
    "  Wherigo.ZonePoint(0.0001, 0.0004, 0), Wherigo.ZonePoint(0.0001, 0, 0)",
    "}",
    "return cart",
  ].join("\n"))
  await play(page).click()
  await expect(page.locator("#id-tab-btn-playstop")).toHaveAttribute("aria-label", "Stop cartridge")
  const walk = position => page.evaluate(position => new Promise(resolve => {
    window.require(["lib/m_map"], map => {
      map.setPlayerLocation(position)
      resolve()
    })
  }), position)
  const row = page.locator("#id-listscreen-items-0")
  const route = row.locator(".wig-route")
  const arrow = route.locator(".wig-route-arrow")
  // The angle the arrow is drawn at, clockwise from straight up (north).
  const angle = () => arrow.evaluate(svg => {
    const m = new DOMMatrix(getComputedStyle(svg).transform)
    return Math.round((Math.atan2(m.b, m.a) * 180 / Math.PI + 360) % 360)
  })

  // South of the zone: the arrow points up, and sits right of the name.
  await page.locator("#id-mainscreen-items-1").click()
  await expect(route).toBeVisible()
  await walk({ lat: -0.0004, lng: 0.0002 })
  await expect(route).toBeVisible()
  await expect(route.locator(".wig-route-distance")).toHaveText("44m")
  await expect(route).toHaveAttribute("aria-label", "44m to the north")
  expect(await angle()).toBe(0)
  const name = await row.locator(".wig-list-name").boundingBox()
  const box = await route.boundingBox()
  expect(box.x).toBeGreaterThanOrEqual(name.x + name.width)
  expect(await arrow.evaluate(svg => getComputedStyle(svg).fill)).toBe("rgb(17, 17, 17)")

  // West of it: the open list follows, and the arrow now points right.
  await walk({ lat: 0.00005, lng: -0.0003 })
  await expect(route.locator(".wig-route-distance")).toHaveText("33m")
  expect(await angle()).toBe(90)

  // Inside: a tick in place of the arrow.
  await walk({ lat: 0.00005, lng: 0.0002 })
  await expect(route).toHaveAttribute("aria-label", "You are here")
  await expect(route.locator(".wig-arrived")).toBeVisible()
  await expect(arrow).toHaveCount(0)

  // A phone shows the same, and light ink on dark rows.
  await page.setViewportSize({ width: 390, height: 844 })
  await walk({ lat: -0.0004, lng: 0.0002 })
  await expect(route.locator(".wig-route-distance")).toHaveText("44m")
  await expect(route).toBeVisible()
  expect(await angle()).toBe(0)
  await page.evaluate(() => document.documentElement.setAttribute("data-theme", "dark"))
  expect(await arrow.evaluate(svg => getComputedStyle(svg).fill)).toBe("rgb(242, 245, 250)")
})

test("the player starts 100 feet outside the first active zone, on the side of the starting location", async ({ page }) => {
  // The first zone is inactive, so the pin goes by the second. The starting
  // location is far to the east of it.
  await open(page, "first-zone.lua", [
    'require "Wherigo"',
    "local cart = Wherigo.ZCartridge()",
    "cart.Name = 'First zone'",
    "cart.StartingLocation = Wherigo.ZonePoint(0.00005, 0.01, 0)",
    "local function box(name, active, lat, lng)",
    "  local zone = Wherigo.Zone(cart)",
    "  zone.Name = name",
    "  zone.Active = active",
    "  zone.Visible = true",
    "  zone.Points = {",
    "    Wherigo.ZonePoint(lat, lng, 0), Wherigo.ZonePoint(lat, lng + 0.0004, 0),",
    "    Wherigo.ZonePoint(lat + 0.0001, lng + 0.0004, 0), Wherigo.ZonePoint(lat + 0.0001, lng, 0)",
    "  }",
    "end",
    "box('Not yet', false, 0.01, 0.01)",
    "box('First stage', true, 0, 0)",
    "function cart:OnStart() Wherigo.MessageBox{Text = 'Cartridge started'} end",
    "return cart",
  ].join("\n"))
  await play(page).click()
  await expect(popup(page)).toContainText("Cartridge started")
  const pin = await page.evaluate(() => new Promise(resolve => {
    window.require(["lib/m_gps"], gps => resolve({ ...gps.getPlayerLocation() }))
  }))
  // East edge at lng 0.0004; 30.48 m further east is about 0.000274 degrees.
  expect(pin.lat).toBeCloseTo(0.00005, 6)
  expect((pin.lng - 0.0004) * 111320).toBeGreaterThan(30.4)
  expect((pin.lng - 0.0004) * 111320).toBeLessThan(31.5)
})
