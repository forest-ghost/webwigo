const { test, expect } = require("@playwright/test")
const { fixture, compiled } = require("./fixtures/cartridges.cjs")

test("street tiles identify the site without sharing the page URL", async ({ page, baseURL }) => {
  const tiles = []
  await page.route("**/*", async route => {
    const request = route.request()
    if (request.url().startsWith("https://tile.openstreetmap.org/")) {
      tiles.push(request.headers().referer)
      return route.abort()
    }
    if (!request.url().startsWith(baseURL)) return route.abort()
    if (request.resourceType() === "document") {
      // A restrictive document default must not strip identification from tiles.
      const response = await route.fetch()
      return route.fulfill({ response, headers: { ...response.headers(), "referrer-policy": "no-referrer" } })
    }
    return route.continue()
  })
  await page.goto("/?example=private")
  await expect(page.locator(".leaflet-control-attribution")).toContainText("OpenStreetMap contributors")
  await expect.poll(() => tiles.length).toBeGreaterThan(0)
  expect([...new Set(tiles)]).toEqual([baseURL])
})

test("a local frame can load, restart and exit with a compact custom toolbar", async ({ page, baseURL }) => {
  await page.route("**/*", route => {
    if (route.request().url() === baseURL + "frame")
      return route.fulfill({ contentType: "text/html", body: '<style>body{margin:0}iframe{border:none;width:100%;height:100%}</style><script>localStorage.setItem("webwigo-classic-toolbar","on")</script><iframe src="/"></iframe>' })
    return route.request().url().startsWith(baseURL) ? route.continue() : route.abort()
  })
  await page.goto("/frame")
  const frame = page.frameLocator("iframe")
  await page.evaluate(async () => {
    const api = document.querySelector("iframe").contentWindow.WebWigo
    if (api.apiVersion !== 1) throw Error("Unsupported version")
    window.player = await api.connect({
      title: "A <b>long</b> title", labels: { tools: "Inspect", settings: "Options", action: "Details" },
      controls: { restart: true, files: false, playStop: false, classic: false },
      onExit() { window.exited = true }, onAction() { window.details = true }
    })
  })
  const button = name => frame.getByRole("button", { name, exact: true })
  await expect(frame.locator(".toolbar-brand")).toHaveText("A <b>long</b> title")
  await expect(frame.locator("#menu-shortcuts")).toBeHidden()
  await expect(button("Restart")).toBeDisabled()
  for (const id of ["id-start-choose", "id-tab-btn-load", "id-toolbar-reload"])
    await expect(frame.locator("#" + id)).toBeHidden()
  await expect(page.evaluate(() => player.load("https://example.invalid/a.lua"))).rejects.toThrow()
  expect(await page.evaluate(() => player.load(new File(["bad"], "bad.lua")).catch(e => e.message))).toMatch(/cartridge/i)
  await page.evaluate(code => player.load(new File([code], "game.lua"), true), fixture("gameplay.lua").toString())
  const prompt = frame.locator("#id-messagebox")
  await expect(prompt).toContainText("Choose a test")
  await frame.getByText("Gameplay", { exact: true }).click()
  await expect(prompt).toContainText("Open the task")
  page.once("dialog", dialog => dialog.accept())
  await button("Restart").click()
  await expect(prompt).toContainText("Choose a test")
  await expect(button("Inspect")).toBeVisible()
  await expect(button("Options")).toBeVisible()
  await page.setViewportSize({width: 320, height: 640})
  await expect(button("Back")).toBeVisible()
  await expect(button("Restart")).toBeHidden()
  await button("Menu").click()
  await expect(button("Restart")).toBeVisible()
  await expect(frame.locator("summary", { hasText: "Options" })).toBeVisible()
  await button("Details").click()
  await page.setViewportSize({width: 1140, height: 800})
  await expect(button("Inspect")).toBeVisible()
  await expect(button("Restart")).toBeVisible()
  await button("Back").click()
  expect(await page.evaluate(() => window.exited && window.details)).toBe(true)
})

test("a test reference uses only host data and stays with one load", async ({ page, baseURL }) => {
  await page.route("**/*", route => {
    if (route.request().url() === baseURL + "frame")
      return route.fulfill({ contentType: "text/html", body: '<iframe src="/" width="900" height="650"></iframe>' })
    return route.request().url().startsWith(baseURL) ? route.continue() : route.abort()
  })
  await page.goto("/frame")
  const frame = page.frameLocator("iframe")
  const label = frame.locator(".test-target-label")
  await page.evaluate(async code => {
    const api = document.querySelector("iframe").contentWindow.WebWigo
    window.host = await api.connect({ controls: { files: false } })
    window.file = new File([code], "test.lua")
  }, fixture("gameplay.lua").toString())
  await expect(page.evaluate(() => host.load(file, true, {testTarget: {lat: 999, lng: 0, radius: 10}}))).rejects.toThrow()
  await page.evaluate(() => host.load(file, true, {testTarget: {lat: 0.05, lng: 0.048, radius: 12, label: "<b>Guide</b>"}}))
  await expect(label).toHaveText("<b>Guide</b>")
  await expect(label.locator("b")).toHaveCount(0)
  await expect(frame.locator("#id-messagebox")).toContainText("Choose a test")
  await page.evaluate(() => host.restart())
  await expect(frame.locator("#id-messagebox")).toContainText("Choose a test")
  await expect(label).toHaveCount(1)
  await page.evaluate(() => host.load(file, true))
  await expect(frame.locator("#id-messagebox")).toContainText("Choose a test")
  await expect(label).toHaveCount(0)
})

for (const files of [false, true]) {
  test("test target switch stays separate from hidden zones with file controls " + (files ? "on" : "off"), async ({ page, baseURL }) => {
    await page.route("**/*", route => {
      if (route.request().url() === baseURL + "frame")
        return route.fulfill({ contentType: "text/html", body: '<iframe src="/" width="1000" height="700"></iframe>' })
      return route.request().url().startsWith(baseURL) ? route.continue() : route.abort()
    })
    await page.goto("/frame")
    const frame = page.frameLocator("iframe")
    await frame.locator("#id-tab-btn-hidden-zones").waitFor({ state: "attached" })
    const label = frame.locator(".test-target-label")
    const toggle = frame.locator("#id-test-target-toggle")
    const hidden = frame.locator("#id-tab-btn-hidden-zones")
    await page.evaluate(async ({ files, bytes }) => {
      const api = document.querySelector("iframe").contentWindow.WebWigo
      window.host = await api.connect({ controls: { files }, labels: { testTarget: "Show test target" } })
      window.file = new File([new Uint8Array(bytes)], "test.gwc")
      window.preview = { testTarget: { lat: 0.05, lng: 0.048, radius: 12 } }
      await host.load(file, true, preview)
    }, { files, bytes: Array.from(compiled()) })
    await expect(frame.locator("#id-messagebox")).toContainText("Audio requested")
    await expect(hidden).toBeDisabled()
    if (!files) {
      await frame.getByRole("button", { name: "Settings", exact: true }).click()
      await expect(hidden).toBeHidden()
      await expect(toggle).toHaveAccessibleName("Show test target")
      await expect(toggle).toHaveAttribute("aria-pressed", "true")
      await expect(label).toHaveCount(1)
      await toggle.click()
      await expect(toggle).toHaveAttribute("aria-pressed", "false")
      await expect(label).toHaveCount(0)
      await expect(frame.locator(".test-target")).toHaveCount(0)
      await page.evaluate(() => host.restart())
      await expect(frame.locator("#id-messagebox")).toContainText("Audio requested")
      await expect(label).toHaveCount(0)
      await page.evaluate(() => host.load(file, true, preview))
      await expect(label).toHaveCount(1)
      await expect(toggle).toHaveAttribute("aria-pressed", "true")
      await page.evaluate(() => host.load(file, true))
    }
    await expect(frame.locator("#id-messagebox")).toContainText("Audio requested")
    await expect(label).toHaveCount(0)
    await expect(toggle).toHaveCount(0)
    await expect(hidden).toBeDisabled()
    await expect(hidden).toHaveAttribute("aria-pressed", "false")
  })
}
