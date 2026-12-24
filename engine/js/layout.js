(function() {
  // Phones and short touch screens get the compact layout. The style sheets
  // repeat this query in their @media rules.
  var QUERY = "(max-width: 700px), (max-height: 480px) and (pointer: coarse)"
  var MODE_KEY = "explorer-layout-mode"
  var native = window.matchMedia(QUERY)
  var coarse = window.matchMedia("(pointer: coarse)")
  var tall = window.matchMedia("(orientation: portrait)")

  // Settings > Screen layout > Automatic, the default, follows the shape of
  // the screen: taller than wide gets the sheet, wider than tall gets the
  // Emulator window. Any other choice there turns it off until picked again.
  var auto = true
  try { auto = localStorage.getItem(MODE_KEY) !== "manual" } catch (error) {}

  // The shape of the window decides. On a touch screen an on-screen
  // keyboard shortens the page, which must not count as turning it
  // sideways, so the shape stays as it was while a text box has the focus.
  var lastPortrait = tall.matches
  function typing() {
    var field = document.activeElement
    return !!field && (field.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(field.tagName)) &&
      !/^(button|checkbox|radio|range|file|submit|reset|image|color)$/.test(field.type || "")
  }
  function portrait() {
    if (!(coarse.matches && typing()))
      lastPortrait = tall.matches
    return lastPortrait
  }

  function isCompact() {
    return native.matches && (!auto || portrait())
  }

  // The compact @media rules are switched on and off from here, so the
  // style sheets and the scripts always agree on the layout. Rules for the
  // desktop only are switched the other way. Phone rules that also need a
  // short screen keep that part of their query.
  var rules = { compact: [], wide: [], short: [] }
  function squash(text) {
    return text.replace(/\s/g, "")
  }
  function collect(list) {
    Array.prototype.forEach.call(list || [], function(rule) {
      if (rule.media && rule.type === 4) {
        var text = squash(rule.media.mediaText)
        if (text === squash(QUERY))
          rules.compact.push(rule)
        else if (/max-width:700px.*max-height:640px/.test(text))
          rules.short.push(rule)
        else if (/min-width:701px/.test(text) && /48[01]px/.test(text))
          rules.wide.push(rule)
      }
      try {
        collect(rule.cssRules)
      } catch (error) {}
    })
  }
  Array.prototype.forEach.call(document.styleSheets, function(sheet) {
    try {
      collect(sheet.cssRules)
    } catch (error) {
      // A style sheet from another site cannot be read, and has no layout rules.
    }
  })

  var listeners = []
  var current = null
  function update() {
    var compact = isCompact()
    if (compact === current)
      return
    var first = current === null
    current = compact
    rules.compact.forEach(function(rule) { rule.media.mediaText = compact ? "all" : "not all" })
    rules.wide.forEach(function(rule) { rule.media.mediaText = compact ? "not all" : "all" })
    rules.short.forEach(function(rule) { rule.media.mediaText = compact ? "(max-height: 640px)" : "not all" })
    if (!first) {
      var event = { matches: compact, media: QUERY }
      listeners.slice().forEach(function(listener) { listener.call(layoutQuery, event) })
    }
  }

  // Stands in for window.matchMedia(QUERY), which the scripts used before
  // the Automatic layout, and tells them when the layout changes.
  var layoutQuery = {
    media: QUERY,
    get matches() { return current },
    addEventListener: function(type, listener) {
      if (type === "change" && listeners.indexOf(listener) < 0)
        listeners.push(listener)
    },
    removeEventListener: function(type, listener) {
      var at = listeners.indexOf(listener)
      if (type === "change" && at >= 0)
        listeners.splice(at, 1)
    }
  }
  layoutQuery.addListener = function(listener) { layoutQuery.addEventListener("change", listener) }
  layoutQuery.removeListener = function(listener) { layoutQuery.removeEventListener("change", listener) }

  ;[native, coarse, tall].forEach(function(query) {
    if (query.addEventListener)
      query.addEventListener("change", update)
    else
      query.addListener(update)
  })
  if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener)
    window.screen.orientation.addEventListener("change", update)
  window.addEventListener("orientationchange", update)
  window.addEventListener("resize", update)
  // The keyboard has gone once the text box lets go of the focus.
  document.addEventListener("focusout", function() { setTimeout(update, 0) })

  window.webwigoCompactQuery = QUERY
  window.webwigoCompactScreen = layoutQuery
  // The compact rules as written, for js/app/look.js to copy into the
  // desktop sheet column.
  window.webwigoCompactRules = rules.compact
  window.webwigoLayout = {
    auto: function() { return auto },
    portrait: portrait,
    setAuto: function(on) {
      auto = on
      try { localStorage.setItem(MODE_KEY, on ? "auto" : "manual") } catch (error) {}
      update()
    },
    // Listen for the screen turning even while the compact layout stays put,
    // since a desktop or tablet switches between the window and the column.
    onTurn: function(listener) {
      tall.addEventListener ? tall.addEventListener("change", listener) : tall.addListener(listener)
      if (window.screen && window.screen.orientation && window.screen.orientation.addEventListener)
        window.screen.orientation.addEventListener("change", listener)
      window.addEventListener("orientationchange", listener)
    }
  }
  update()
})()
