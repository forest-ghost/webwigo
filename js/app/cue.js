/*
    This program is free software: you can redistribute it and/or modify
    it under the terms of the GNU General Public License as published by
    the Free Software Foundation, either version 3 of the License, or
    (at your option) any later version.

    This program is distributed in the hope that it will be useful,
    but WITHOUT ANY WARRANTY; without even the implied warranty of
    MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
    GNU General Public License for more details.

    You should have received a copy of the GNU General Public License
    along with this program.  If not, see <https://www.gnu.org/licenses/>.
*/

// Keep native scrolling for touch, wheel and keyboard. Mobile browsers hide
// their scrollbars at rest, so give each overflowing viewport a visible thumb.
define([], function() {
  const playerSurfaces = [
    "#id-emul", "#id-splashscreen", "#id-splashscreen-description",
    ".wig-message-body", ".wig-question-body", ".wig-command-scroll > #id-detailscreen-items"
  ]

  function watch(view) {
    const commands = view.id === "id-detailscreen-items"
    const rail = commands ? view.nextElementSibling : document.createElement("div")
    if (!commands) {
      rail.setAttribute("aria-hidden", "true")
      rail.append(document.createElement("div"))
    }
    rail.classList.add("wig-scroll-track")
    rail.dataset.scrollFor = view.id || view.classList[0] || view.parentElement.id
    const thumb = rail.firstElementChild
    thumb.classList.add("wig-scroll-thumb")
    // Suppress native gutters before measuring so removing a desktop
    // scrollbar cannot change wrapping and invalidate the measured range.
    view.classList.add("wig-scroll-viewport")
    const focusable = view.hasAttribute("tabindex")
    let range = 0, travel = 0, grab = 0, frame

    function position() {
      if (!range) return
      const y = Math.min(range, Math.max(0, view.scrollTop))
      thumb.style.transform = "translateY(" + travel * y / range + "px)"
      view.toggleAttribute("data-scroll-end", range - y <= 1)
      view.style.setProperty("--fade-above", y <= 1 ? "0px" : Math.min(6, y) + "px")
      view.style.setProperty("--fade-below", range - y <= 1 ? "0px" : Math.min(10, range - y) + "px")
    }

    // Keep the rail beside the native viewport, outside its scrolling content.
    // Measure relative to the positioned ancestor, including nested scrollers.
    function place() {
      // Layout offsets are stable while cards scale or slide into place.
      const host = rail.offsetParent
      let top = view.offsetTop
      let right = view.offsetLeft + view.offsetWidth
      if (view.offsetParent !== host) {
        const rect = view.getBoundingClientRect()
        const box = host?.getBoundingClientRect()
        top = rect.top - (box?.top || 0) + (host ? host.scrollTop - host.clientTop : 0)
        right = rect.right - (box?.left || 0) + (host ? host.scrollLeft - host.clientLeft : 0)
      }
      const start = view.id === "id-start" ? document.getElementById("header").offsetHeight : 0
      // Leave the sticky footer and its independently scrollable commands clear.
      const foot = view.id === "id-emul" && view.querySelector(":scope > #id-detailscreen:not([hidden]) .wig-detail-foot")
      const covered = foot && getComputedStyle(foot).position === "sticky" ? foot.offsetHeight : 0
      const height = Math.max(24, view.offsetHeight - start - covered)
      const inset = Math.min(10, Math.floor(height / 8))
      rail.style.top = top + start + inset + "px"
      rail.style.left = right + "px"
      rail.style.height = (height - 2 * inset) + "px"
    }

    function measure() {
      frame = 0
      // The poster has its own outer viewport. Its entrance transform
      // momentarily enlarges the parent without adding scrollable text.
      const poster = view.id === "id-emul" && view.querySelector(":scope > #id-splashscreen:not([hidden])")
      const visible = !poster && view.clientHeight > 0 && view.scrollHeight > view.clientHeight + 1 &&
        ["auto", "scroll"].includes(getComputedStyle(view).overflowY)
      if (!visible) {
        if (!range) return
        range = 0
        view.classList.remove("wig-scrollable")
        view.removeAttribute("data-scroll-end")
        view.style.removeProperty("--fade-above")
        view.style.removeProperty("--fade-below")
        if (!focusable) view.removeAttribute("tabindex")
        if (commands) view.parentElement.classList.remove("has-scrollbar")
        else rail.remove()
        return
      }
      if (!range) {
        view.classList.add("wig-scrollable")
        if (!focusable) view.tabIndex = 0
      }
      if (commands) view.parentElement.classList.add("has-scrollbar")
      else {
        if (rail.parentElement !== view.parentElement) view.parentElement.append(rail)
        place()
      }
      range = view.scrollHeight - view.clientHeight
      const height = rail.clientHeight
      const size = Math.min(height - 8, Math.max(24, height * view.clientHeight / view.scrollHeight))
      travel = height - size
      thumb.style.height = size + "px"
      position()
    }

    function schedule() {
      if (!frame) frame = requestAnimationFrame(measure)
    }
    // Content can rewrap, expand or change while its viewport stays capped.
    const resize = new ResizeObserver(schedule)
    const children = new Set()
    function content() {
      for (const el of children) {
        if (el.parentElement === view) continue
        resize.unobserve(el)
        children.delete(el)
      }
      for (const el of view.children) {
        if (!children.has(el)) {
          resize.observe(el)
          children.add(el)
        }
      }
      schedule()
    }
    const changes = new MutationObserver(content)
    changes.observe(view, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ["hidden", "open"] })
    resize.observe(view)
    content()
    view.addEventListener("scroll", position, { passive: true })
    view.addEventListener("load", schedule, true)
    view.addEventListener("animationend", schedule)

    function drag(event) {
      if (!event.isPrimary || !rail.hasPointerCapture(event.pointerId) || !travel) return
      const offset = event.clientY - rail.getBoundingClientRect().top - grab
      view.scrollTop = range * offset / travel
    }
    rail.addEventListener("pointerdown", event => {
      if (!event.isPrimary || event.button !== 0) return
      event.preventDefault()
      grab = event.target === thumb ? event.clientY - thumb.getBoundingClientRect().top : thumb.offsetHeight / 2
      rail.setPointerCapture(event.pointerId)
      drag(event)
    })
    rail.addEventListener("pointermove", drag)
    // Stop WebKit retargeting taps to a command that just scrolled into view.
    rail.addEventListener("touchend", event => {
      if (event.cancelable) event.preventDefault()
    }, { passive: false })
    rail.addEventListener("click", event => event.stopPropagation())
    rail.addEventListener("wheel", event => {
      if (event.ctrlKey) return
      event.preventDefault()
      view.scrollTop += event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? view.clientHeight : 1)
    }, { passive: false })

    return {
      schedule,
      dispose() {
        cancelAnimationFrame(frame)
        resize.disconnect()
        changes.disconnect()
        view.removeEventListener("scroll", position)
        view.removeEventListener("load", schedule, true)
        view.removeEventListener("animationend", schedule)
        view.classList.remove("wig-scroll-viewport")
        if (!commands) rail.remove()
      }
    }
  }

  return function setupScrollbars(extraSurfaces = []) {
    const surfaces = playerSurfaces.concat(extraSurfaces).join(",")
    if (!window.ResizeObserver || !window.PointerEvent) return
    const active = new Map()
    function register(view) {
      if (!active.has(view)) active.set(view, watch(view))
    }
    document.querySelectorAll(surfaces).forEach(register)
    // Only the player replaces its screens. The launcher and map controls
    // are inserted directly into the page and map respectively.
    const screens = new MutationObserver(records => {
      for (const [view, watcher] of active) {
        if (!view.isConnected) {
          watcher.dispose()
          active.delete(view)
        }
      }
      for (const record of records) {
        for (const node of record.addedNodes) {
          if (node.nodeType !== 1 || !node.isConnected) continue
          if (node.matches(surfaces)) register(node)
          node.querySelectorAll(surfaces).forEach(register)
        }
      }
    })
    screens.observe(document.body, { childList: true })
    screens.observe(document.getElementById("id-emul"), { childList: true, subtree: true })
    const map = document.getElementById("id-emap")
    if (map) screens.observe(map, { childList: true })
    window.addEventListener("resize", () => active.forEach(w => w.schedule()))
  }
})
