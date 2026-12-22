// Trusted, same-origin frames only. Keep all reader and emulator details here.
define(["app/app0", "app/load", "lib/m_rdr", "lib/m_emu", "app/emap"], function(app, ViewLoad, reader, emulator, ViewEMap) {
  return function connect(options) {
    var labels = options.labels || {}
    var controls = options.controls || {}
    var header = $("#header")
    var brand = header.find(".toolbar-brand")
    var compact = window.webwigoCompactScreen
    var loader = ViewLoad()

    document.documentElement.setAttribute("data-embedded", "")
    if (controls.fieldMedia === false)
      document.documentElement.setAttribute("data-host-field-media", "")
    if (/^#[0-9a-f]{6}$/i.test(options.color))
      header.css("background", options.color)
    if (options.title)
      brand.text(options.title).attr("title", options.title).addClass("embed-title")

    function button(label, handler) {
      return $("<button>", { type: "button", "class": "menu-action" }).text(label).on("click", handler)
    }
    if (typeof options.onExit === "function") {
      button(labels.exit || "Back", function() { options.onExit() })
        .addClass("embed-exit").insertBefore(brand)
    }

    // Keep the same controls and handlers when moving between layouts.
    var actions = []
    function action(label, handler) {
      var item = $("<li>").addClass("embed-action").append(button(label, handler))
      actions.push(item)
      return item.children()
    }
    function restart() {
      if (!reader.getReader()) throw Error("No cartridge loaded")
      $.fn.fullpage.moveTo(SECTION_HOME)
      emulator.Start()
      emulator.Play()
    }
    if (controls.restart) {
      var reset = action(labels.restart || "Restart", function() {
        if (!emulator.isPlaying() || window.confirm("Restart and discard the current progress?"))
          restart()
      })
      reset.prop("disabled", !reader.getReader())
      reader.on("evt-gwx-loaded", function() { reset.prop("disabled", false) })
    }
    if (typeof options.onAction === "function")
      action(labels.action || "More", function() { options.onAction() })

    function arrange() {
      var menu = $("#id-builder-tools").next()
      $("#id-builder-tools").parent().toggleClass("embed-hidden",
        controls.tools === false && (!compact.matches || (controls.settings === false && !actions.length)))
      actions.forEach(function(item, index) {
        if (compact.matches)
          item.insertBefore(menu.children(".mobile-menu-section").first())
        else if (index === 0 || controls.tools === false)
          item.insertBefore($("#id-builder-tools").parent())
        else
          item.appendTo(menu)
      })
    }
    app.configureMenu(labels, controls)
    compact.addEventListener("change", arrange)
    arrange()

    // A saved standalone shortcut preference must not override a host menu.
    $("#id-shortcut-bar-toggle").parent().addClass("embed-hidden")
    $(document).trigger("webwigo-embedded")
    if (controls.files === false) {
      $("#id-start, .load-action, #id-tab-load-toaster").addClass("embed-hidden")
      $("#id-load-another").parent().addClass("embed-hidden")
      function blockDrop(event) {
        if (Array.from(event.dataTransfer.types).includes("Files")) {
          event.preventDefault()
          event.stopImmediatePropagation()
        }
      }
      ;["dragenter", "dragover", "drop"].forEach(function(type) {
        window.addEventListener(type, blockDrop, true)
      })
    }
    if (controls.reload === false || controls.files === false)
      $(".reload-action, .desktop-reload-action").addClass("embed-hidden")
    if (controls.playStop === false)
      $("#id-tab-btn-playstop, #id-stop-cartridge").parent().addClass("embed-hidden")
    if (controls.classic === false)
      header.find('a[href^="classic/"]').parent().addClass("embed-hidden")

    return {
      restart: restart,
      load: async function(file, autoplay, preview) {
        // Accept Files across realms, never URL strings or arbitrary handles.
        Blob.prototype.slice.call(file, 0, 0)
        if (typeof file.name !== "string") throw TypeError("Expected a local File")
        // A host testing its own draft may supply a map reference. No file
        // or player preference can request it or supply its coordinates.
        var target = controls.files === false && preview && preview.testTarget
        if (target && (!Number.isFinite(target.lat) || Math.abs(target.lat) > 85.0511287 ||
                       !Number.isFinite(target.lng) || Math.abs(target.lng) > 180 ||
                       !Number.isFinite(target.radius) || target.radius <= 0 || target.radius > 500))
          throw TypeError("Invalid test target")
        if (target) target = { lat: target.lat, lng: target.lng, radius: target.radius, label: target.label }
        await new Promise(function(resolve, reject) {
          loader.loadFile(file, function(error) {
            if (error) reject(Error(error))
            else resolve()
          })
        })
        ViewEMap().setTestTarget(target, labels.testTarget)
        if (autoplay) emulator.Play()
      }
    }
  }
})
