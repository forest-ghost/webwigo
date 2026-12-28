/*
    Copyright (C) 2019 Nicolas Bertin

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

// Shared by both player shells. Keep host controls and game state outside this file.
(function() {
  "use strict"

  // Fetch once while the prompt is queued. The screen queue owns the timeout.
  // Retain just the upcoming image, including any field metadata from the host.
  function pictures(source) {
    let prepared
    let tickets = new WeakMap()
    function preload(media) {
      if (!media) return
      const slot = prepared = {media}
      return new Promise(resolve => {
        source().getImage(media, (url, field, name) => {
          if (!url || prepared !== slot) return resolve()
          const image = new Image()
          slot.image = image
          image.onload = async () => {
            try { await image.decode?.() } catch {}
            if (slot === prepared) slot.ready = {url, field, name}
            resolve()
          }
          image.onerror = () => resolve()
          image.src = url
        })
      })
    }

    function assign(id, media, present) {
      const img = document.getElementById(id)
      if (!img) return
      const ticket = {}
      tickets.set(img, ticket)
      if (!media) {
        img.removeAttribute("src")
        img.alt = img.title = ""
        if (present) present(img)
        return
      }
      function show(url, field, name) {
        if (tickets.get(img) !== ticket || !img.isConnected) return
        img.alt = img.title = name || source().getMediaName?.(media) || ""
        if (url) {
          if (img.getAttribute("src") !== url) img.src = url
        } else img.removeAttribute("src")
        if (present) present(img, field)
      }
      const cached = prepared?.media === media && prepared.ready
      if (cached) show(cached.url, cached.field, cached.name)
      else source().getImage(media, show)
    }
    return {
      preload,
      reset() { prepared = undefined; tickets = new WeakMap() },
      setimage(data, present) {
        const id = data.id + "-img"
        // An inventory item can gain or lose its picture while it is open.
        if (data.id === "id-detailscreen") {
          const img = document.getElementById(id)
          if (!data.media) {
            if (img) { tickets.delete(img); img.remove() }
            return
          }
          if (!img) {
            const picture = new Image()
            picture.id = id
            picture.className = "wig-image"
            document.querySelector("#id-detailscreen .wig-image-container")?.append(picture)
          }
        }
        assign(id, data.media, present)
      },
      seticon(data) { assign(data.id+"-ico", data.icon) }
    }
  }

  function focusQuestion(element) {
    const first = element.find("input, button").first()
    if (first.length && window.webwigoCompactScreen?.matches)
      first[0].focus({preventScroll:true})
    else first.trigger("focus")
  }

  // A fast swipe can leave a browser fling open after the list has stopped
  // moving. The next tap then ends the fling without producing a click.
  function handleCommandTaps(list) {
    if (!list || !("onscrollend" in list)) return
    var lastMove = null
    var tap = null
    function cancel() { tap = null }
    list.addEventListener("scroll", function() {
      cancel()
      lastMove = performance.now()
    }, { passive: true })
    list.addEventListener("scrollend", function() { lastMove = null })
    list.addEventListener("touchstart", function(event) {
      cancel()
      // Leave normal taps and touches that stop moving content to the browser.
      if (lastMove === null || performance.now() - lastMove < 100 || event.touches.length !== 1) return
      var button = event.target.closest("button:enabled")
      if (button && list.contains(button))
        tap = { button: button, start: event.touches[0], time: event.timeStamp }
    }, { passive: true })
    list.addEventListener("touchmove", cancel, { passive: true })
    list.addEventListener("touchcancel", cancel)
    list.addEventListener("touchend", function(event) {
      var hit = tap
      cancel()
      if (!hit || event.defaultPrevented || !event.cancelable || event.touches.length ||
          event.timeStamp - hit.time > 500 || !list.contains(hit.button)) return
      var end = event.changedTouches[0]
      if (end.identifier !== hit.start.identifier ||
          Math.hypot(end.clientX - hit.start.clientX, end.clientY - hit.start.clientY) > 8 ||
          !hit.button.contains(document.elementFromPoint(end.clientX, end.clientY))) return
      // Replace only this tap's compatibility click, using the existing handler.
      event.preventDefault()
      hit.button.click()
    }, { passive: false })
  }

  function requestGameAudio() {
    // On iPhone, ambient game sounds follow Silent Mode. Media playback can bypass it.
    try {
      const session = navigator.audioSession
      if (session && session.type === "auto") session.type = "ambient"
    } catch {
      // Keep normal playback if the browser restricts audio session changes.
    }
  }

  function watchKeyboard(viewport) {
    var updateVisibleArea = function() {
      // The page's own height. An iPhone reports window.innerHeight as
      // only the part still showing, so the document's height is used to
      // tell an on-screen keyboard from browser bars settling.
      var page = Math.max(window.innerHeight, document.documentElement.clientHeight)
      // Safari can pan and resize the visual viewport separately. Follow
      // both for the active question only. Keep the map's layout intact.
      var root = document.documentElement
      // Safari may still be panned when a reply opens the next message.
      // Keep the header and that message aligned until the viewport settles.
      var input = document.querySelector("#id-getinput:not([hidden]) #id-getinput-value")
      var continuing = root.hasAttribute("data-answer-keyboard") &&
        document.querySelector("#id-emul > :is(#id-getinput, #id-messagebox):not([hidden])")
      var typing = (input || continuing) && window.webwigoCompactScreen.matches &&
        viewport.height > 0 && Math.abs(viewport.scale - 1) < 0.01 &&
        (page - viewport.height >= 60 || viewport.height <= 440 || viewport.offsetTop > 1)
      if (typing) {
        root.style.setProperty("--answer-top", Math.max(0, viewport.offsetTop) + "px")
        root.style.setProperty("--answer-height", viewport.height + "px")
        root.setAttribute("data-answer-keyboard", "")
      } else if (root.hasAttribute("data-answer-keyboard")) {
        root.removeAttribute("data-answer-keyboard")
        root.style.removeProperty("--answer-top")
        root.style.removeProperty("--answer-height")
      }
      // Leave the general layout alone while the keyboard is open or zoomed.
      if (typing || page - viewport.height * (viewport.scale || 1) >= 60)
        return
      document.documentElement.style.setProperty("--webwigo-bottom-inset", "0px")
      document.documentElement.style.setProperty("--webwigo-visible-height", window.innerHeight + "px")
    }
    // The field sits outside the question scroller. Forcing a scroll on
    // each keyboard resize would move the field as Safari changes height.
    viewport.addEventListener("resize", updateVisibleArea)
    viewport.addEventListener("scroll", function() {
      if (document.documentElement.hasAttribute("data-answer-keyboard") ||
          document.getElementById("id-getinput-value")) updateVisibleArea()
    })
    document.addEventListener("focusin", function(event) {
      if (event.target.id === "id-getinput-value") updateVisibleArea()
    })
    // iOS does not always report the keyboard closing, so measure again.
    document.addEventListener("focusout", function() {
      setTimeout(updateVisibleArea, 100)
      setTimeout(updateVisibleArea, 500)
      // An iPhone can leave the page a little way down after its keyboard
      // closes, which showed the next question lower than it belongs.
      // The page itself never scrolls, so its resting place is the top.
      setTimeout(function() {
        if (!/^(INPUT|TEXTAREA|SELECT)$/.test((document.activeElement || {}).tagName) && (window.scrollY || document.documentElement.scrollTop || document.body.scrollTop)) {
          window.scrollTo(0, 0)
          document.body.scrollTop = 0
        }
      }, 120)
    })
    updateVisibleArea()
  }

  function sheetMotion(panel) {
    function stopSheetGlide() {
      panel.getAnimations?.().forEach(function(animation) {
        if (animation.id === "sheet-glide")
          animation.cancel()
      })
    }
    var lastSheet = null
    var still = window.matchMedia("(prefers-reduced-motion: reduce)")
    return function(bounds) {
      if (!bounds) { lastSheet = null; return }
      // The phone sheet glides from its old height to the new one. It
      // is already laid out at the new size, so it starts shifted by
      // the difference; while it comes down, a block of its own colour
      // follows underneath so the map does not show through.
      var sheet = window.webwigoCompactScreen.matches && panel.getClientRects().length > 0 &&
        document.documentElement.getAttribute("data-mobile-layout") === "sheet"
      // Full-screen prompts stay anchored, including while the keyboard
      // changes height. Cancel any glide left over from the map sheet.
      if (sheet && panel.querySelector("#id-emul > :is(#id-messagebox, #id-getinput):not([hidden])")) {
        lastSheet = null
        stopSheetGlide()
        return
      }
      var by = sheet && lastSheet !== null ? Math.round(bounds.height - lastSheet) : 0
      lastSheet = sheet ? bounds.height : null
      if (Math.abs(by) < 40 || still.matches || !panel.animate)
        return
      stopSheetGlide()
      var from = { transform: "translateY(" + by + "px)" }
      if (by < 0)
        from.boxShadow = "0 " + -by + "px 0 0 " + getComputedStyle(panel).backgroundColor
      var timing = { duration: 260, easing: "cubic-bezier(.2, .8, .2, 1)" }
      panel.animate([from, { transform: "translateY(0)" }], timing).id = "sheet-glide"
      // The tabs along the bottom edge stay where they are meanwhile.
      var tabs = panel.querySelector(".mobile-category-bar")
      if (tabs && tabs.offsetHeight)
        tabs.animate([{ transform: "translateY(" + -by + "px)" }, { transform: "translateY(0)" }], timing)
    }
  }

  // The compact Back button lives in the header, outside the dialog's
  // Tab loop. Use the same focus stops as jQuery UI at both boundaries.
  function browsingKeys(panel, headerBack) {
    const shown = el => el && el.getClientRects().length && getComputedStyle(el).visibility === "visible"
    const blocked = () => panel.querySelector("#id-emul > :is(#id-getinput,#id-messagebox,#id-splashscreen):not([hidden])") ||
      document.querySelector("dialog[open],.modal.in,.dropdown.open")
    const current = () => panel.querySelector("#id-emul > :is(#id-listscreen,#id-detailscreen):not([hidden])")
    const label = row => row.querySelector(".wig-list-name")?.textContent.trim()
    const backButton = () => [headerBack, ...panel.querySelectorAll(".window-back,.mobile-back,.mobile-close")].find(shown)
    let origin, returning
    function followScreen(screen, opening) {
      const step = {screen}
      if (!opening) returning = step
      // The screen queue recreates list rows when it reveals the list.
      const observer = new MutationObserver(() => {
        if (current() === screen && !blocked()) return
        stop()
        if (blocked()) return
        const list = current()
        if (opening) {
          // WebKit can keep focus on a row after its list is hidden.
          if (list?.id === "id-detailscreen" &&
              (document.activeElement === document.body || screen.contains(document.activeElement)))
            backButton()?.focus({preventScroll:true})
          return
        }
        const category = screen.dataset.category
        if (list && (list.id !== "id-listscreen" || list.dataset.category !== category)) return
        if (list && category && step.closeCategory === category) {
          backButton()?.click()
          return
        }
        const rows = list ? Array.from(list.querySelectorAll(".wig-list-item")) : []
        const matches = origin && origin.category === category ? rows.filter(row => label(row) === origin.name) : []
        const tab = [...panel.querySelectorAll(".mobile-category-bar button, #id-mainscreen button")]
          .find(el => shown(el) && (el.dataset.category === category || el.id === "id-mainscreen-items-" + category))
        const previous = matches.length === 1 ? matches[0] : matches.find(row => row.id === origin.id)
        const destination = previous || rows[0] || tab
        destination?.focus()
      })
      const timer = setTimeout(stop, 500)
      function stop() {
        if (returning === step) returning = null
        clearTimeout(timer)
        observer.disconnect()
      }
      observer.observe(panel, {subtree:true, childList:true, attributes:true, attributeFilter:["hidden"]})
    }
    function trackClick(event) {
      const row = event.target.closest(".wig-list-item")
      const screen = current()
      if (row && screen?.contains(row)) {
        origin = {id:row.id, name:label(row), category:screen.dataset.category}
        if (event.detail === 0) followScreen(screen, true)
      } else if (screen && event.detail === 0 && shown(event.target) && !blocked() &&
        event.target.closest(".screen-back,.window-back,.mobile-back,.mobile-close,#id-detailscreen-ok,#id-listscreen-back"))
        followScreen(screen, false)
      else if (event.target.closest(".mobile-category-bar,#id-mainscreen"))
        origin = null
    }
    panel.addEventListener("click", trackClick, true)
    headerBack.addEventListener("click", trackClick, true)
    document.addEventListener("keydown", event => {
      if ((event.key !== "Tab" && event.key !== "Escape") || event.defaultPrevented || event.isComposing ||
          event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey) return
      const target = event.target
      if (target !== headerBack && !panel.contains(target) && target !== document.body) return
      if (!current() || blocked() || !shown(panel)) return
      if (event.key === "Escape") {
        if (event.repeat || event.shiftKey || target.isContentEditable || target.closest("input,textarea,select")) return
        const back = backButton()
        if (!back) return
        event.preventDefault()
        event.stopPropagation()
        // A second press can arrive before the queued Back finishes.
        // Back rebuilds the list. Only close the same parent category.
        if (returning && returning.screen === current()) {
          returning.closeCategory = panel.querySelector("#id-emul > #id-listscreen[hidden]")?.dataset.category
          return
        }
        back.focus({preventScroll:true})
        back.click()
      } else if (shown(headerBack)) {
        const stops = window.jQuery(panel).find(":tabbable").get()
        const first = stops[0], last = stops[stops.length - 1]
        const next = target === headerBack ? (event.shiftKey ? last : first) :
          target === (event.shiftKey ? first : last) ? headerBack : null
        if (!next) return
        event.preventDefault()
        event.stopPropagation()
        next.focus()
      }
    }, true)
  }

  // Foundation already supplies nearest-first order. Reapply its object
  // number tie break only when one point differs by floating-point noise.
  function nearbyOrder(items) {
    function samePoint(a, b) {
      return Number.isFinite(a.distance) && Number.isFinite(b.distance) &&
        Math.abs(a.distance - b.distance) <= 1e-6 &&
        Number.isFinite(a.location?.lat) && Number.isFinite(b.location?.lat) &&
        Number.isFinite(a.location?.lng) && Number.isFinite(b.location?.lng) &&
        Math.abs(a.location.lat - b.location.lat) <= 1e-8 &&
        Math.abs(a.location.lng - b.location.lng) <= 1e-8
    }

    // Compare against the first row so a chain of near ties cannot
    // swallow a real difference. Never mutate the engine's catalog.
    let rows = items
    for (let start = 0; start < items.length;) {
      let end = start + 1
      let ordered = true
      while (end < items.length && samePoint(items[start], items[end])) {
        if (items[end].idx < items[end - 1].idx) ordered = false
        end++
      }
      if (!ordered) {
        if (rows === items) rows = items.slice()
        const tied = items.slice(start, end).sort((a, b) => a.idx - b.idx)
        for (let i = start; i < end; i++) rows[i] = tied[i - start]
      }
      start = end
    }
    return rows
  }

  // Reconcile every catalog, including updates while another screen is open.
  // Use the latest objects for details and commands. Reset clears the screen's
  // items, so IDs are never carried over to a different adventure.
  function orderNearby(previous, items) {
    if (!items.length || items.some(item => !Number.isInteger(item.idx))) return items
    const remaining = new Map(items.map(item => [item.idx, item]))
    if (remaining.size !== items.length) return items
    if (!previous.length) return nearbyOrder(items)
    const rows = []
    for (const {idx} of previous) {
      if (remaining.has(idx)) {
        rows.push(remaining.get(idx))
        remaining.delete(idx)
      }
    }
    return remaining.size ? rows.concat(nearbyOrder([...remaining.values()])) : rows
  }

  function nearbyRows() {
    let previous = []
    return function(items) {
      if (!items.length || items.some(item => !Number.isInteger(item.idx)) ||
          new Set(items.map(item => item.idx)).size !== items.length) {
        previous = []
        return items
      }
      const rows = items
      // Preserve the actual buttons (including focus and pending taps) if
      // nothing used by the row template or the click handler changed.
      if (rows.length === previous.length && rows.every((item, i) => {
        const old = previous[i]
        return item.idx === old.idx && item.name === old.name && item.description === old.description &&
          item.icon === old.icon && item.complete === old.complete && item.clickable === old.clickable
      })) return null
      previous = rows.map(({idx, name, description, icon, complete, clickable}) =>
        ({idx, name, description, icon, complete, clickable}))
      return rows
    }
  }

  window.WherigoPlayerUI = Object.freeze({nearbyRows, orderNearby, pictures, focusQuestion, handleCommandTaps, requestGameAudio, watchKeyboard, sheetMotion, browsingKeys})
})()
