const { test, expect } = require("@playwright/test")

async function openInstrument(page, key, result, options = {}) {
  const lua = [
    'local W = require "Wherigo"',
    'local cart = W.ZCartridge()',
    'cart.Name = "Device without pictures"',
    'local item = W.ZItem(cart)',
    'item.Name = "My tool"',
    'item.Description = "Check position to take your first reading."',
    'item.Visible = true',
    'local cmd = W.ZCommand{Text = "Check position"}',
    'item:AddCommand("' + key + '", cmd)',
    'cmd.Enabled = true',
    'cmd.CmdWith = false',
    'function item:On' + key + '()',
    '  self.Description = "' + result + '"',
    '  W.ShowScreen(W.DETAILSCREEN, self)',
    'end',
    'function cart:OnStart() item:MoveTo(W.Player) end',
    'return cart'
  ].join("\n")
  await page.addInitScript(() => localStorage.setItem("webwigo-basemap", "off"))
  await page.goto("/")
  if (options.host) await page.evaluate(() => document.documentElement.setAttribute("data-host-field-media", ""))
  await page.locator("#id-tab-btn-load").click()
  await page.locator("#id-load-loc-inp").setInputFiles({name:"tool.lua", buffer:Buffer.from(lua), mimeType:"text/plain"})
  await page.locator("#id-splashscreen-play").click()
  await page.locator("#id-mainscreen-items-3").click()
  await page.locator("#id-listscreen .wig-list-item").click()
}

for (const [type,reading] of [["temperature","Warm!"],["reverse","38 m from the final"],["cardinal","West"],["eight","Northwest"],["degrees","38°"]]) {
  test("standard inventory command without media - " + type, async ({page}) => {
    await openInstrument(page, "Use_wr1_" + type, reading)
    const button = page.locator(".wig-instrument")
    await expect(button).toHaveAttribute("data-instrument", type)
    await expect.poll(() => button.locator("img").evaluate(img => img.naturalWidth)).toBe(192)
    await button.click()
    await expect(page.locator("#id-detailscreen-desc")).toHaveText(reading)
    await expect(page.getByRole("button",{name:"Check position",exact:true})).toBeVisible()
  })
}
for (const [key,host] of [["Use",false],["Use_wr2_temperature",false],["Use_wr1_temperature",true]]) {
  test("plain UI for unsupported or host-rendered command " + key, async ({page}) => {
    await openInstrument(page,key,"Cool!",{host})
    await expect(page.locator(".wig-instrument")).toHaveCount(0)
    await page.getByRole("button",{name:"Check position",exact:true}).click()
    await expect(page.locator("#id-detailscreen-desc")).toHaveText("Cool!")
  })
}
