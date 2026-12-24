// A chart is just another view of the inventory report. Never read hidden
// game state, simulate hits, or manufacture commands the cartridge didn't offer.
define([], function() {
  const rounds = [37, 75, 155]
  const labels = { ".": "Unknown", o: "Water", X: "Hit", S: "Sunk", "?": "Ship", "-": "Outside" }
  const glyphs = { ".": "", o: "•", X: "×", S: "◆", "?": "?", "-": "" }
  const letters = "ABCDEFGHI"
  const coord = (i, n) => letters[Math.floor(i/n)] + (i%n+1)
  function el(tag, name, value) {
    const node = document.createElement(tag)
    node.className = name
    if (value !== undefined) node.textContent = value
    return node
  }

  function parse(item) {
    if (item.name !== "Battleship" || typeof item.description !== "string" ||
        item.description.length > 600 || !item.commands || item.commands.some(c => c.cmdwith)) return
    const lines = item.description.trim().split(/\r?\n|<br\s*\/?>/i)
    if (lines.at(-1) === "") lines.pop()
    // The original tap game exposes only unfired coordinates.
    if (lines.length === 5 && /^(Choose a square\.|[A-D][1-4] (hit!|miss\.))$/.test(lines[0])) {
      const cells = lines.slice(1).flatMap(row => row.trim().split(/\s+/))
      if (cells.length !== 16 || cells.some((v,i) => v !== coord(i,4) && v !== "XX" && v !== "--")) return
      const enabled = item.commands.filter(c => c.enabled)
      if (!enabled.length || enabled.some(c => !cells.includes(c.text) || !/^[A-D][1-4]$/.test(c.text))) return
      return { size:4, cells:cells.map(c => c==="XX"?"X":c==="--"?"o":"."), report:lines[0] }
    }
    if (lines.length !== 15 || lines[3].trim() !== "123456789") return
    const head = /^Fleet ([0-5])\/5 \| ([A-I][1-9]|Outside field|Waiting for GPS)$/.exec(lines[0])
    const ammo = /^37 mm: (\d{1,2}) \| 75 mm: (\d{1,2}) \| 155 mm: (\d{1,2})$/.exec(lines[2])
    const rows = lines.slice(4,13)
    if (!head || !ammo || rows.some((s,i) => !/^[A-I] [oXS.?-]{9}$/.test(s) || s[0] !== letters[i])) return
    if (item.commands.some(c => !/^(Fire (37|75|155) mm|New field)$/.test(c.text))) return
    return { size:9, cells:rows.flatMap(row => row.slice(2).split("")), report:lines[1], sunk:head[1],
      position:head[2], ammo:ammo.slice(1).map(Number) }
  }

  // New command nodes are supplied on every update. Keep the native click
  // handler and disabled state and add the current quantity and shot radius.
  function decorate(button, index, left) {
    const radius = [23,34,42][index]
    const title = rounds[index]+" mm"
    button.classList.add("fleet-fire")
    button.setAttribute("aria-label","Fire "+title+", "+left+" remaining, "+radius+" foot radius")
    const shell = el("span","fleet-shell shell-"+index)
    shell.setAttribute("aria-hidden","true")
    const caption = el("span","fleet-caliber",title)
    caption.append(el("small","",radius+" ft"))
    button.replaceChildren(shell,caption,el("b","fleet-count",left))
  }

  function render(screen, item) {
    if (!screen) return
    const data = parse(item)
    let panel = screen.querySelector(".fleet-log")
    const actions = screen.querySelector("#id-detailscreen-items")
    const quick = data?.size === 4
    screen.classList.toggle("fleet-active",!!data)
    screen.classList.toggle("fleet-quick",quick)
    if (!data) { panel?.remove(); return }
    const commands = Array.from(actions.querySelectorAll("button"))
    if (quick) {
      for (const button of commands) button.dataset.square = button.textContent.trim()
    } else {
      rounds.forEach((caliber,i) => {
        const button = commands.find(b => b.textContent.trim() === "Fire "+caliber+" mm")
        if (button) decorate(button,i,data.ammo[i])
      })
    }
    // GPS refreshes with no visible change should not reset focus or announce
    // the same report again.
    if (panel?.reportText === item.description) return
    if (!panel) {
      panel = el("section","fleet-log")
      panel.setAttribute("aria-label","Fleet chart")
      screen.querySelector("#id-detailscreen-desc").after(panel)
    }
    panel.reportText = item.description
    const summary = el("div","fleet-summary")
    const at = data.position
    summary.append(el("b","",quick ? "Find both sections" : data.sunk+" / 5 sunk"),
      el("span","",quick ? "4 × 4" : at.length === 2 ? "You · "+at : at))
    const feedback = el("div","fleet-result",data.report)
    feedback.setAttribute("role","status")
    const board = el("div","fleet-sea")
    const n = data.size
    if (!quick) {
      board.append(el("span","fleet-axis","↑"))
      for (let col=1;col<=n;col++) board.append(el("span","fleet-axis",col))
    }
    data.cells.forEach((value,i) => {
      const id = coord(i,n)
      if (!quick && i%n===0) board.append(el("span","fleet-axis",id[0]))
      const text = value==="." && quick ? id : glyphs[value]
      const cell = el(quick?"button":"span","fleet-cell",text)
      cell.dataset.mark = value
      if (quick) {
        cell.type = "button"
        cell.disabled = !commands.some(b => b.dataset.square===id)
        cell.onclick = () => actions.querySelector('[data-square="'+id+'"]')?.click()
      } else cell.setAttribute("role","img")
      const here = id===at
      cell.classList.toggle("fleet-here",here)
      cell.setAttribute("aria-label",id+" "+labels[value]+(here?", your position":""))
      board.append(cell)
    })
    const legend = el("div","fleet-key")
    for (const mark of quick ? ["o","X"] : ["o","X","S"]) {
      const key = el("span","",labels[mark])
      key.prepend(el("b","",glyphs[mark]))
      legend.append(key)
    }
    panel.replaceChildren(summary,board,legend,feedback)
    if (!quick) {
      const retry = !data.ammo.some(Boolean)
      const hint = retry ? "Remaining ships marked ? · Start again here" :
        at==="Outside field" ? "Return inside the circle to fire" :
        at==="Waiting for GPS" ? "Waiting for a position" :
        "Fire here · Choose a shell"
      if (data.sunk!=="5") panel.append(el("div","fleet-hint",hint))
      document.dispatchEvent(new Event("webwigo-field-ready"))
    }
  }
  return { render, parse }
})
