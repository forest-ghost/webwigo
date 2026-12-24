const {test} = require("@playwright/test");
const assert = require("node:assert/strict");

const actions = Array.from({length: 12}, (_, i) => i + 1);
const scenario = `
  cart.StartingLocation = Wherigo.ZonePoint(48, 1, 0)
  tool = Wherigo.ZItem(cart)
  tool.Name = "Field kit"
  tool.Visible = true
  tool.Commands = {
    ${actions.map(i => `Action${i} = Wherigo.ZCommand{Text="Action ${i}", CmdWith=false, Enabled=true}`).join(",\n    ")}
  }
  ${actions.map(i => `function tool:OnAction${i}() Wherigo.MessageBox{Text="Selected ${i}"} end`).join("\n  ")}
  function cart:OnStart() tool:MoveTo(Wherigo.Player) end
`;

test.skip(({browserName}) => browserName !== "chromium", "The fling uses Chromium touch input.");
test.use({isMobile: true, viewport: {width: 390, height: 740}, hasTouch: true});

test("the scrollbar follows overflow and the first tap after a fling selects one command", async ({page}) => {
  const lua = 'require "Wherigo"\ncart = Wherigo.ZCartridge()\ncart.Name = "Scroll test"\n' + scenario + "return cart";
  await page.addInitScript(() => localStorage.setItem("webwigo-basemap", "off"));
  await page.goto("/");
  await page.locator("#id-tab-btn-load").click();
  await page.locator("#id-load-loc-inp").setInputFiles({
    name: "commands.lua", mimeType: "text/plain", buffer: Buffer.from(lua)
  });
  await page.locator("#id-splashscreen-play").click();
  await page.getByText("Inventory", {exact: true}).filter({visible: true}).last().tap();
  await page.locator("#id-listscreen").getByText("Field kit", {exact: true}).tap();
  const list = page.locator("#id-detailscreen-items");
  const last = list.locator("button").last();
  await last.waitFor();
  await list.evaluate(el => {
    window.commandClicks = [];
    el.addEventListener("click", e => window.commandClicks.push(e.target.textContent.trim()), true);
  });

  const track = page.locator(".wig-command-track");
  const thumb = track.locator("span");
  await thumb.waitFor();
  await page.setViewportSize({width: 390, height: 2300});
  await track.waitFor({state: "hidden"});
  assert.ok(await list.evaluate(el => el.scrollHeight <= el.clientHeight));
  await page.setViewportSize({width: 390, height: 740});
  await thumb.waitFor();
  await thumb.click({trial: true});
  const rail = await track.boundingBox();
  const grip = await thumb.boundingBox();
  assert.ok(grip.height < rail.height);
  assert.ok(await list.evaluate(el => el.lastElementChild.getBoundingClientRect().right <=
    el.nextElementSibling.getBoundingClientRect().left + 1), "the scrollbar must not cover a command");
  const x = grip.x + grip.width / 2;
  await page.mouse.move(x, grip.y + 4);
  await page.mouse.down();
  await page.mouse.move(x, rail.y + rail.height - 2, {steps: 5});
  await page.mouse.up();
  await page.waitForFunction(() => {
    const el = document.querySelector("#id-detailscreen-items");
    return el.scrollTop + el.clientHeight >= el.scrollHeight - 1;
  });
  // A rail tap must cancel the browser's follow-up click even on browsers
  // that would normally send it to a nearby command (WebKit).
  await track.evaluate(el => el.addEventListener("touchend", event => {
    window.railTapHandled = event.defaultPrevented;
  }, {once: true}));
  await page.touchscreen.tap(x, rail.y + 2);
  assert.equal(await page.evaluate(() => window.railTapHandled), true);
  await page.waitForFunction(() => document.querySelector("#id-detailscreen-items").scrollTop === 0);
  assert.deepEqual(await page.evaluate(() => window.commandClicks), [], "the rail must only scroll");

  // Fling to the boundary. Setting scrollTop directly doesn't reproduce Chromium
  // consuming the next tap to finish the fling after the list looks stationary.
  const client = await page.context().newCDPSession(page);
  await list.click({trial: true});
  const rect = await list.boundingBox();
  const touch = (type, y) => client.send("Input.dispatchTouchEvent", {
    type, touchPoints: y == null ? [] : [{x: rect.x + rect.width / 2, y: rect.y + y}]
  });
  const atBottom = () => list.evaluate(el => el.scrollHeight - el.scrollTop <= el.clientHeight + 1);
  assert.equal(await atBottom(), false, "commands must overflow");
  for (let swipe = 0; swipe < 4 && !await atBottom(); swipe++) {
    await touch("touchStart", rect.height - 10);
    for (let i = 1; i <= 6; i++) {
      await touch("touchMove", rect.height - 10 - (rect.height - 20) * i / 6);
    }
    await touch("touchEnd");
    await page.waitForTimeout(400);
  }
  assert.equal(await atBottom(), true);
  assert.deepEqual(await page.evaluate(() => window.commandClicks), [], "swiping must not select");
  const label = (await last.innerText()).trim();
  await last.tap();
  await page.locator("#id-messagebox").getByText(label.replace("Action", "Selected"), {exact: true}).waitFor();
  assert.deepEqual(await page.evaluate(() => window.commandClicks), [label]);
});
