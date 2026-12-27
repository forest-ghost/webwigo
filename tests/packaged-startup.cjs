// Run against the packaged site. The main Playwright suite uses the loose
// source files, which deliberately do not need a build step.
const { test } = require("node:test")
const assert = require("node:assert/strict")
const path = require("node:path")
const { chromium, webkit } = require("playwright")
const { serve } = require("../tools/player-tests.cjs")
const { fixture, archive, compiled } = require("./fixtures/cartridges.cjs")

async function openPlayer(t, engine) {
  const server = await serve(path.resolve(__dirname, "../dist"))
  t.after(() => server.close())
  const site = "http://127.0.0.1:" + server.address().port + "/"
  const browser = await engine.launch()
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: "reduce" })
  page.setDefaultTimeout(10000)
  return { site, page }
}

for (const engine of [chromium, webkit]) {
  test(engine.name() + " packaged startup keeps early choice and loads each resource once", async t => {
    const { page, site } = await openPlayer(t, engine)
    const errors = [], paths = []
    page.on("pageerror", e => errors.push(e.message))
    let release
    const held = new Promise(resolve => { release = resolve })
    await page.route("**/*", async route => {
      const url = route.request().url()
      if (!url.startsWith(site)) return route.abort()
      const file = new URL(url).pathname
      paths.push(file)
      if (file === "/js/app/app1.js") await held
      return route.continue()
    })
    await page.goto(site, { waitUntil: "domcontentloaded" })
    const assets = await page.locator('meta[name="webwigo-assets"]').getAttribute("content")
    assert.match(assets, /^[a-f0-9]{16}$/)
    assert.equal(await page.locator("#id-webwigo-about #webwigo-build").textContent(), "Build " + assets.slice(0, 8))
    try {
      const [picker] = await Promise.all([
        page.waitForEvent("filechooser"),
        page.locator("#id-start-choose").click()
      ])
      await picker.setFiles({ name:"gameplay.lua", mimeType:"text/plain", buffer:fixture("gameplay.lua") })
      await page.getByText(/gameplay.lua opens when it is ready/).waitFor()
    } finally {
      release()
    }
    await page.locator("#id-splashscreen-play").waitFor()
    assert.deepEqual(errors, [])
    assert.equal(paths.filter(p => p === "/js/app/app1.js").length, 1)
    assert.equal(paths.filter(p => p.endsWith("nunito-black-webwigo.woff2")).length, 1)
    assert.deepEqual(paths.filter(p => p.includes("/tpl/") || p.startsWith("/engine/") ||
      /awesome-markers|underscore\.string|prism\.|jszip|lua\.vm/.test(p)), [])
    assert.deepEqual(paths.filter(p => p.startsWith("/css/")), ["/css/player.css"])
    assert.ok(await page.evaluate(() => window.require.defined("app/code") &&
      window.require.defined("app/data") && !window.require.defined("app/embed")))
  })

  test(engine.name() + " packaged player reuses templates and resets tools when the cartridge changes", async t => {
    const { page, site } = await openPlayer(t, engine)
    await page.goto(site, { waitUntil: "networkidle" })
    await page.locator("#id-load-loc-inp").waitFor({ state: "attached" })
    const distances = await page.evaluate(() => {
      const tpl = window.require("lib/m_tpl")
      const compile = _.template
      let count = 0
      const labels = []
      const target = $("<div id='check-routing'>").appendTo("body")
      try {
        _.template = function(...args) { count++; return compile(...args) }
        for (const units of ["metric", "imperial"]) {
          localStorage.setItem(tpl.UNITS_KEY, units)
          for (const distance of [0.5, 10, 1000, 1610, 200000]) {
            tpl.setrouting({ id:"check", distance, bearing:-90, needrouting:true }, tpl.routxs)
            labels.push(target.find("p").text())
          }
        }
      } finally {
        target.remove()
        _.template = compile
      }
      return { count, labels }
    })
    assert.deepEqual(distances, { count:1, labels:["0m","10m","1.0km","1.6km","200km","0ft","32ft","0.6mi","1.0mi","124mi"] })

    async function load(name, buffer) {
      await page.locator("#id-tab-btn-load").click()
      await page.locator("#id-load-loc-inp").setInputFiles({ name, mimeType:"application/octet-stream", buffer })
      await page.locator("#id-tab-load-toaster").waitFor({ state:"hidden" })
      await page.locator("#id-splashscreen-play").waitFor()
    }
    async function info() {
      await page.locator("#id-builder-tools").click()
      await page.locator("#id-tab-btn-info").click()
      const text = await page.locator("#id-tab-info-toaster").innerText()
      await page.keyboard.press("Escape")
      return text
    }
    await load("example.gwz", await archive())
    assert.match(await info(), /example\.gwz/)
    await page.locator("#id-builder-tools").click()
    await page.locator("#id-tab-btn-data").click()
    await page.locator("#id-data .data-file-sound").waitFor()
    await page.locator('#menu-left a[href="#map"]').click()
    await load("compiled.gwc", compiled())
    assert.match(await info(), /compiled\.gwc[\s\S]*3 \(1 Lua, 0 images, 1 sounds, 1 others\)/)
    assert.ok(await page.locator("#id-tab-btn-data").isDisabled())
    assert.equal(await page.locator("#id-data img").count(), 0)
    assert.ok(await page.evaluate(() => {
      const gwc = window.require("lib/m_rdr").getReader()
      function media(id) {
        let result
        gwc.getMediaData(id, value => { result = value })
        return result
      }
      return media(1).startsWith("blob:") && media(1) === media("1.wav") && media(999) === ""
    }))
  })
}
