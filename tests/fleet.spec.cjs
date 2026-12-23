const { test, expect } = require("@playwright/test")

test("chart delegates only visible commands and leaves other items alone", async ({page,baseURL}) => {
  await page.route("**/*",r=>r.request().url().startsWith(baseURL)?r.continue():r.abort())
  await page.goto("/",{waitUntil:"networkidle"})
  await page.evaluate(async()=>{
    const fleet = await new Promise(resolve=>window.require(["lib/m_fleet"],resolve))
    const screen = document.createElement("section")
    document.body.replaceChildren(screen)
    const desc = document.createElement("p")
    desc.id="id-detailscreen-desc"
    const buttons = document.createElement("div")
    buttons.id="id-detailscreen-items"
    screen.append(desc,buttons)
    window.shots=[]
    window.showChart = (description,commands) => {
      desc.textContent=description
      buttons.replaceChildren()
      for (const label of commands) {
        const button=document.createElement("button")
        button.textContent=label
        button.onclick=()=>window.shots.push(label)
        buttons.append(button)
      }
      fleet.render(screen,{name:"Battleship",description,commands:commands.map(text=>({text,enabled:true}))})
    }
  })
  const render=(desc,cmds)=>page.evaluate(([report,c])=>window.showChart(report,c),[desc,cmds])
  const cells=page.locator(".fleet-cell")
  const quick="A1 miss.<BR>-- A2 A3 A4<BR>B1 B2 B3 B4<BR>C1 C2 C3 C4<BR>D1 D2 D3 D4<BR>"
  await render(quick,["A2","B1"])
  await expect(cells).toHaveCount(16)
  await expect(cells.nth(0)).toBeDisabled()
  await expect(cells.nth(2)).toBeDisabled()
  await cells.nth(1).click()
  const field=["Fleet 1/5 | C6","<b>Report</b>","37 mm: 24 | 75 mm: 10 | 155 mm: 4","  123456789",
    ..."ABCDEFGHI".split("").map(c=>c+" ........."),"Key","North up"].join("<BR>")
  await render(field,["Fire 155 mm"])
  await expect(cells).toHaveCount(81)
  await expect(page.locator(".fleet-here")).toHaveAccessibleName("C6 Unknown, your position")
  await expect(page.locator(".fleet-result")).toHaveText("<b>Report</b>")
  await page.locator(".fleet-fire").click()
  await expect.poll(()=>page.evaluate(()=>window.shots)).toEqual(["A2","Fire 155 mm"])
  await render(field,["Open journal"])
  await expect(cells).toHaveCount(0)
  await expect(page.getByRole("button",{name:"Open journal"})).toBeVisible()
  await render("Fleet 1/5 | C6",["Fire 37 mm"])
  await expect(cells).toHaveCount(0)
})

test("visible field follows the inventory report and resets with the map",async ({page,baseURL})=>{
  await page.route("**/*",r=>r.request().url().startsWith(baseURL)?r.continue():r.abort())
  await page.goto("/",{waitUntil:"networkidle"})
  await page.evaluate(async()=>{
    const [L,fleet,makeMap]=await new Promise(resolve=>window.require(["leaflet","lib/m_fleet","app/fleetmap"],(...args)=>resolve(args)))
    const host=document.createElement("div")
    host.style.cssText="height:400px;width:400px"
    document.body.prepend(host)
    const map=L.map(host,{maxZoom:20}).setView([0,0],18)
    const view=makeMap(map,()=>{})
    const screen=document.createElement("section")
    screen.innerHTML='<p id="id-detailscreen-desc"></p><div id="id-detailscreen-items"><button>Fire 37 mm</button></div>'
    // The normal emulator panel is mounted on Play. This parser fixture
    // supplies its sheet container without opening a real cartridge.
    const emulator=document.getElementById("id-emul")
    const panel=document.createElement("div")
    panel.id="emulator-panel"
    emulator.before(panel)
    panel.append(emulator)
    emulator.prepend(screen)
    const points=Array.from({length:48},(_,i)=>[Math.cos(i*Math.PI/24)*38.1/111195,Math.sin(i*Math.PI/24)*38.1/111195])
    const zone={idx:3,visible:true,center:[0,0],points}
    const polygon=L.polygon(points).addTo(map)
    window.gridFixture={view,zone,polygon}
    const rows=[..."ABCDEFGHI"].map(c=>c+" .........")
    rows[4]="E ....X...."
    const description=["Fleet 0/5 | E5","Hit","37 mm: 7 | 75 mm: 0 | 155 mm: 1","  123456789",...rows,"Key","North up"].join("<BR>")
    fleet.render(screen,{name:"Battleship",description,commands:[{text:"Fire 37 mm",enabled:true}]})
    view.inserted({...zone,visible:false},polygon)
  })
  const grid=page.locator("svg.fleet-map")
  await expect(grid).toHaveCount(0)
  await page.evaluate(()=>{const {view,zone,polygon}=window.gridFixture;view.inserted(zone,polygon)})
  await expect(grid.locator('[data-square="E5"].fleet-position')).toHaveAttribute("data-mark","X")
  await expect(grid.locator('[data-square="D4"]')).toHaveAttribute("data-mark",".")
  await page.setViewportSize({width:390,height:844})
  await page.evaluate(()=>{
    document.documentElement.dataset.mobileLayout="sheet"
  })
  const style=(selector,property)=>page.locator(selector).first().evaluate((el,k)=>getComputedStyle(el)[k],property)
  await expect.poll(()=>style(".fleet-log","position")).toBe("fixed")
  expect(await style(".fleet-sea","display")).toBe("none")
  expect(await style(".fleet-fire","display")).not.toBe("none")
  expect(await style(".fleet-key","display")).toBe("none")
  await page.evaluate(()=>document.querySelector(".fleet-map-toggle").click())
  await expect(grid).toHaveCount(0)
  expect(await style(".fleet-sea","display")).toBe("grid")
  await page.evaluate(()=>document.querySelector(".fleet-map-toggle").click())
  await expect(grid).toHaveCount(1)
  await page.evaluate(()=>window.gridFixture.view.reset())
  await expect(grid).toHaveCount(0)
  await expect(page.locator(".fleet-map-toggle")).toHaveCount(0)
})
