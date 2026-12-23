const { test, expect } = require("@playwright/test")
const { archive, compiled, fixture } = require("./fixtures/cartridges.cjs")
const { crc32 } = require("node:zlib")

// Add one optional chunk to a regular PNG, without an authoring tool.
function poster(kind, payload = "", version = 1) {
  const png = fixture("../../img/webwigo-app-192.png")
  const data = Buffer.from(payload)
  const chunk = Buffer.alloc(14 + data.length)
  chunk.writeUInt32BE(data.length + 2)
  chunk.write("wrVP", 4)
  chunk[8] = version
  chunk[9] = kind
  data.copy(chunk, 10)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, -4)), chunk.length - 4)
  return Buffer.concat([png.subarray(0, 33), chunk, png.subarray(33)])
}

async function cartridge(picture, code) {
  const lua = [
    'local W = require "Wherigo"',
    'local cart = W.ZCartridge()',
    'cart.Name = "Field test"',
    'local image = W.ZMedia(cart)',
    'image.Resources = {{ Type = "png", Filename = "clue.png" }}',
    code, 'return cart'
  ].join("\n")
  return archive({ "cartridge.lua": lua, "clue.png": picture })
}

async function play(page, picture, code) {
  const buffer = await cartridge(picture, code)
  await page.goto("/")
  await page.locator("#id-tab-btn-load").click()
  await page.locator("#id-load-loc-inp").setInputFiles({ name: "field.gwz", buffer, mimeType: "application/octet-stream" })
  await page.locator("#id-splashscreen-play").click()
}

test.beforeEach(async ({ page, baseURL }) => {
  await page.addInitScript(() => localStorage.setItem("webwigo-basemap", "off"))
  await page.route("**/*", r => r.request().url().startsWith(baseURL) ? r.continue() : r.abort())
})

const message = [
  'function cart:OnStart()',
  '  W.MessageBox{Text="Follow the path", Media=image, Buttons={"Continue","Skip"},',
  '    Callback=function(button) W.MessageBox{Text=button} end}',
  'end'
].join("\n")

test("a video link waits for a click and never answers its message", async ({ page, context }) => {
  const url = "https://youtu.be/Ab_cd-Ef123?t=42"
  const requests = []
  await context.route("https://youtu.be/**", route => {
    requests.push(route.request().headers().referer)
    return route.fulfill({ contentType: "text/plain", body: "Video destination" })
  })
  await play(page, poster(3, url), message)
  const popup = page.locator("#id-messagebox")
  await expect(popup).toContainText("Follow the path")
  const link = popup.getByRole("link", { name: /Watch on YouTube/ })
  await expect(link).toHaveAttribute("href", url)
  expect(requests).toEqual([])
  const next = context.waitForEvent("page")
  await link.click()
  const tab = await next
  await expect(tab.locator("body")).toHaveText("Video destination")
  expect(await tab.evaluate(() => window.opener)).toBeNull()
  expect(requests).toEqual([undefined])
  await tab.close()
  await popup.getByRole("button", { name: "Skip" }).click()
  await expect(popup).toContainText("Button2")
  await expect(popup.getByRole("link")).toHaveCount(0)
})

test("invalid or unsupported attachments leave the original image and buttons", async ({ page }) => {
  const broken = poster(3, "https://example.org/video")
  broken[43] ^= 1
  await play(page, broken, message)
  await expect(page.locator("#id-messagebox-img")).toBeVisible()
  await expect(page.locator("#id-messagebox a")).toHaveCount(0)
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(page.locator("#id-messagebox")).toContainText("Button1")
})

test("a GWC carries the same link metadata as an archive", async ({ page }) => {
  const href = "https://www.youtube.com/shorts/Ab_cd-Ef123"
  const file = compiled(undefined, { type: 2, bytes: poster(3, href) })
  await page.goto("/")
  await page.locator("#id-tab-btn-load").click()
  await page.locator("#id-load-loc-inp").setInputFiles({ name: "link.gwc", buffer: file, mimeType: "application/octet-stream" })
  await expect(page.locator("#id-splashscreen-play")).toBeVisible()
  const field = await page.evaluate(() => new Promise(resolve => {
    window.require("lib/m_rdr").getReader().getMediaData(1, (src, data) => resolve(data))
  }))
  expect(field).toEqual({ type: "link", href, label: "Watch on YouTube" })
})

test("only valid HTTPS links and supported markers opt in", async ({ page }) => {
  const invalid = [
    "http://example.org", "javascript:alert(1)", "data:text/plain,hello", "https://user:password@example.org",
    "https://example.org/a b", "https://example.org/\\x", "https://example.org/" + "x".repeat(2048)
  ].map(s => poster(3, s))
  invalid.push(poster(6, "", 2), poster(4, "extra"), poster(1), poster(255), poster(8).subarray(0, 47))
  const other = "https://youtube.com.example.org/watch?v=Ab_cd-Ef123"
  const samples = [...invalid, poster(3, other)]
  await page.goto("/", { waitUntil: "networkidle" })
  const results = await page.evaluate(rows => new Promise(resolve => {
    window.require(["lib/m_field"], read => resolve(rows.map(row => read(Uint8Array.from(row)) || null)))
  }), samples.map(b => Array.from(b.subarray(0, 2200))))
  expect(results.pop()).toEqual({ type: "link", href: other, label: "Open video on youtube.com.example.org" })
  expect(results).toEqual(invalid.map(() => null))
})

test("a frame with its own presentation receives just the poster and message", async ({ page }) => {
  const bytes = await cartridge(poster(3, "https://youtu.be/Ab_cd-Ef123"), message)
  await page.route("**/frame", route => route.fulfill({ contentType: "text/html", body: '<iframe src="/"></iframe>' }))
  await page.goto("/frame")
  await page.evaluate(async data => {
    const player = await document.querySelector("iframe").contentWindow.WebWigo.connect({ controls: { fieldMedia: false } })
    await player.load(new File([Uint8Array.from(data)], "test.gwz"), true)
  }, Array.from(bytes))
  const frame = page.frameLocator("iframe")
  await expect(frame.locator("#id-messagebox")).toContainText("Follow the path")
  await expect(frame.locator("#id-messagebox-img")).toBeVisible()
  await expect(frame.locator(".wig-video-link")).toHaveCount(0)
})

const tool = [
  'local item = W.ZItem(cart)',
  'item.Name = "Field instrument"',
  'item.Visible = true',
  'item.Media = image',
  'item.Commands = { Check = W.ZCommand{Text = "Check position", Enabled = true} }',
  'function cart:OnStart() item:MoveTo(W.Player) end',
  'function item:OnCheck()',
  '  self.Description = "25.4 ft from the final"',
  '  W.ShowScreen(W.DETAILSCREEN, self)',
  'end'
].join("\n")

test("the inventory meter uses the real command and keeps the returned units", async ({ page }) => {
  await play(page, poster(4), tool)
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen .wig-list-item").click()
  const button = page.locator(".wig-instrument")
  await button.click()
  await expect(page.locator("#id-detailscreen-desc")).toHaveText("25.4 ft from the final")
  await expect(button.locator("text")).toHaveText("25.4 ft")
  await page.locator("#id-detailscreen-ok").click()
  await expect(button).toHaveCount(0)
})

test("an ordinary item with the same command keeps its picture", async ({ page }) => {
  await play(page, fixture("../../img/webwigo-app-192.png"), tool)
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen .wig-list-item").click()
  await expect(page.locator("#id-detailscreen-img")).toBeVisible()
  await expect(page.locator(".wig-instrument")).toHaveCount(0)
})

test("thermometer shows only the reported band, with motion optional", async ({ page }) => {
  const code = tool.replace('item.Visible = true', 'item.Visible = true\nitem.Description = "Check position to take your first reading."')
    .replace("25.4 ft from the final", "Hot!\\nGetting warmer! Keep going.")
  await play(page, poster(5), code)
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen .wig-list-item").click()
  const gauge = page.locator("[data-thermometer]")
  await expect(gauge).toHaveAttribute("data-reading", "")
  await expect(page.locator("#id-emul")).not.toHaveCSS("background-image", /repeating-radial-gradient/)
  const column = gauge.locator(".wig-column")
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await gauge.click()
  await page.waitForFunction(() => {
    const column = document.querySelector(".wig-column")
    if (!column) return false
    const current = new DOMMatrix(getComputedStyle(column).transform).d
    return current > 0 && current < .82
  })
  await expect(gauge).toHaveAttribute("data-reading", "Hot")
  await expect(page.locator("#id-detailscreen-desc")).toHaveText("Hot! Getting warmer! Keep going.", { useInnerText: true })
  await expect.poll(() => column.evaluate(el => new DOMMatrix(getComputedStyle(el).transform).d)).toBeCloseTo(108 / 130)
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.locator("[data-check-position]").click()
  await expect(gauge).toHaveAttribute("data-reading", "Hot")
  expect(await gauge.evaluate(el => el.getAnimations({ subtree: true }).length)).toBe(0)
})

for (const [kind, prompt, reading, touch] of [
  [5, "Check position to take your first reading.", "Warm!\\nFirst reading. Walk 15 steps and check again."],
  [6, "Check position for a direction from true north.", "South"],
  [6, "Check position for a direction from true north.", "South", true]
]) {
  const instrument = kind === 5 ? "thermometer" : touch ? "touch compass" : "compass"
  test("desktop sheet keeps the " + instrument + " and commands in view", async ({ page }) => {
    await page.setViewportSize({ width: 1536, height: 703 })
    // Desktop Chromium can inherit the host's touch hardware.
    if (kind === 6) await page.addInitScript(enabled => {
      Object.defineProperty(navigator, "maxTouchPoints", { value: enabled ? 5 : 0 })
      Object.defineProperty(window, "DeviceOrientationEvent", { value: { requestPermission() {} } })
    }, Boolean(touch))
    await page.addInitScript(() => {
      localStorage.setItem("webwigo-layout-mode", "manual")
      localStorage.setItem("webwigo-desktop-layout", "sheet")
    })
    let code = tool.replace("item.Visible = true", 'item.Visible = true\nitem.Description = "' + prompt + '"')
      .replace("25.4 ft from the final", reading)
    if (kind === 5) {
      code = code.replace("Check = W.ZCommand", 'Hint = W.ZCommand{Text="Get a hint", Enabled=false}, Check = W.ZCommand')
        .replace("function item:OnCheck()", "function item:OnCheck()\n  self.Commands.Hint.Enabled = true")
    }
    await play(page, poster(kind), code)
    await page.locator('.mobile-category-bar button[data-category="3"]').click()
    await page.locator("#id-listscreen .wig-list-item").click()
    const check = page.locator("#id-detailscreen-items [data-check-position]")
    await expect(page.locator(".wig-instrument")).toBeVisible()
    await expect(page.locator(".wig-heading-toggle")).toHaveCount(touch ? 1 : 0)
    const fits = () => page.locator("#emulator-panel").evaluate(panel => {
      const box = s => panel.querySelector(s).getBoundingClientRect()
      const art = box(".wig-instrument")
      const value = box("#id-detailscreen-desc")
      const tabs = box(".mobile-category-bar")
      const body = panel.querySelector("#id-emul")
      return art.right <= value.left && body.scrollHeight <= body.clientHeight + 1 &&
        !!document.elementFromPoint(tabs.left + 120, panel.getBoundingClientRect().top - 20)?.closest("#id-emap") &&
        [...panel.querySelectorAll("#id-detailscreen-items button, .wig-heading-toggle")].every(button => {
          const r = button.getBoundingClientRect()
          return r.height >= 44 && r.bottom <= tabs.top && r.left >= tabs.left && r.right <= tabs.right
        })
    })
    await expect.poll(fits).toBe(true)
    await check.click()
    await expect(page.locator("#id-detailscreen-desc")).toHaveText(reading.replace("\\n", " "), { useInnerText: true })
    if (kind === 5) await expect(page.getByRole("button", { name: "Get a hint" })).toBeVisible()
    await expect.poll(fits).toBe(true)
    for (const height of [402, 390, 360]) {
      await page.setViewportSize({ width: 1050, height })
      await expect.poll(fits).toBe(true)
    }
  })
}

test("a disabled position command never becomes tappable", async ({ page }) => {
  await play(page, poster(4), tool.replace("Enabled = true", "Enabled = false"))
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen .wig-list-item").click()
  await expect(page.locator("#id-detailscreen-img")).toBeVisible()
  await expect(page.locator(".wig-instrument")).toHaveCount(0)
})

for (const [kind, mode, value, angle] of [
  [5, "temperature", "Warmer"], [6, "cardinal", "West", 270],
  [7, "eight", "Northeast", 45], [8, "degrees", "303°", 303]
]) {
  test(mode + " follows the inventory reading on a phone", async ({ page }) => {
    await page.addInitScript(() => {
      window.headingRequests = []
      Object.defineProperty(navigator, "maxTouchPoints", { value: 5 })
      Object.defineProperty(window, "DeviceOrientationEvent", { configurable: true, value: {
        requestPermission: async absolute => {
          window.headingRequests.push(absolute)
          return window.headingRequests.length === 1 ? "denied" : "granted"
        }
      } })
      Object.defineProperty(screen, "orientation", { value: { angle: 0 }, configurable: true })
    })
    await page.setViewportSize({ width: 390, height: 844 })
    await play(page, poster(kind), tool.replace("25.4 ft from the final", value))
    await page.getByText("Inventory", { exact: true }).filter({ visible: true }).first().click()
    const row = page.locator("#id-listscreen .wig-list-item")
    await expect(row.locator(".wig-list-icon")).toBeVisible()
    await row.click()
    const button = page.locator(".wig-instrument")
    await expect(button).toHaveAttribute("data-instrument", mode)
    const needle = button.locator(".wig-needle")
    if (angle !== undefined) {
      await expect(needle).toBeHidden()
      await expect(page.locator(".wig-heading-toggle")).toBeVisible()
      const {width, height} = await button.boundingBox()
      expect(Math.abs(width - height)).toBeLessThan(1)
    }
    await button.click()
    await expect(page.locator("#id-detailscreen-desc")).toHaveText(value)
    await expect(needle).toBeVisible()
    if (angle !== undefined) await expect(needle).toHaveAttribute("transform", "rotate(" + angle + " 96 96)")
    else await expect(button).toHaveAttribute("data-reading", value)
    const heading = page.locator(".wig-heading-toggle")
    if (angle !== undefined) {
      expect(await page.evaluate(() => window.headingRequests)).toEqual([])
      await heading.click()
      await expect(heading).toHaveText("North up · Retry")
      await heading.click()
      expect(await page.evaluate(() => window.headingRequests)).toEqual([true, true])
      const send = data => page.evaluate(data => window.dispatchEvent(Object.assign(new Event("deviceorientation"), data)), data)
      const rotation = () => button.evaluate(e => e.style.getPropertyValue("--phone-turn"))
      await send({ absolute: false, alpha: 270 })
      expect(await rotation()).toBe("")
      await send({ absolute: true, alpha: 270 })
      expect(await rotation()).toBe("-90deg")
      await expect(heading).toHaveText("Phone compass on")
      await send({ webkitCompassHeading: 20, webkitCompassAccuracy: -1 })
      expect(await rotation()).toBe("-90deg")
      await send({ webkitCompassHeading: 20, webkitCompassAccuracy: 8 })
      expect(await rotation()).toBe("-20deg")
      await page.evaluate(() => { screen.orientation.angle = 90 })
      await send({ absolute: true, alpha: 0 })
      expect(await rotation()).toBe("-90deg")
      await expect(needle).toHaveAttribute("transform", "rotate(" + angle + " 96 96)")
      await expect(page.locator("#id-detailscreen-desc")).toHaveText(value)
      await heading.click()
      await send({ absolute: true, alpha: 42 })
      expect(await rotation()).toBe("")
    } else await expect(heading).toHaveCount(0)
    await page.setViewportSize({ width: 704, height: 360 })
    await expect(page.locator("#id-detailscreen-items button")).toBeInViewport({ ratio: 1 })
  })
}
