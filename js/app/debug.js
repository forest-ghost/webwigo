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

// Desktop debug panel: the cartridge's code docked under the map, with the
// lines that just ran highlighted, next to a running log and a Lua prompt.
define([
  "lib/m_rdr",
  "lib/m_emu",
  "lib/m_engine",
  "app/prefs"
], function(mRDR, mEMU, engine, prefs) {
  var LINE = 18
  var MAX_LOG = 300
  var compact = window.webwigoCompactScreen
  var token = /(--\[\[[\s\S]*?\]\]|--[^\n]*)|("(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|\[\[[\s\S]*?\]\])|\b(and|break|do|else|elseif|end|false|for|function|if|in|local|nil|not|or|repeat|return|then|true|until|while)\b/g

  function escape(text) {
    return text.replace(/[&<>]/g, function(character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;" }[character]
    })
  }

  function highlight(code) {
    var html = ""
    var last = 0
    code.replace(token, function(match, comment, string, keyword, offset) {
      html += escape(code.slice(last, offset)) +
        '<span class="debug-' + (comment ? "comment" : string ? "string" : "keyword") + '">' + escape(match) + "</span>"
      last = offset + match.length
      return match
    })
    return html + escape(code.slice(last))
  }

  return function setupDebugPanel() {
    var toggle = $("#id-debug-panel-toggle")
    var panel = $(
      '<section id="id-debug-panel" aria-label="Debug panel" hidden>' +
        '<div class="debug-resize" role="separator" aria-orientation="horizontal" aria-label="Resize debug panel" tabindex="0"></div>' +
        '<header><strong>Debug</strong><span class="debug-where" aria-live="polite"></span>' +
          '<label><input type="checkbox" id="id-debug-follow" checked> Follow the code</label>' +
          '<button type="button" class="debug-close" aria-label="Close debug panel"><i class="fa fa-times" aria-hidden="true"></i></button>' +
        "</header>" +
        '<div class="debug-cols">' +
          '<div class="debug-code" tabindex="0" aria-label="Cartridge code">' +
            '<div class="debug-code-inner" hidden><pre class="debug-gutter" aria-hidden="true"></pre><div class="debug-marks" aria-hidden="true"></div><pre class="debug-source"></pre></div>' +
            '<p class="debug-empty"></p>' +
          "</div>" +
          '<div class="debug-side">' +
            '<ol class="debug-log" role="log" aria-label="Cartridge log" tabindex="0"></ol>' +
            '<form class="debug-run">' +
              '<input type="text" aria-label="Run a Lua command" aria-keyshortcuts="ArrowUp ArrowDown" placeholder="Run a Lua command" autocomplete="off" spellcheck="false">' +
              '<div class="recall" hidden><span>History</span>' +
                '<button type="button" title="Previous command (↑)" aria-label="Previous command">↑</button>' +
                '<button type="button" title="Next command (↓)" aria-label="Next command">↓</button>' +
              '</div>' +
            '</form>' +
          "</div>" +
        "</div>" +
      "</section>"
    ).insertAfter("#id-emap")
    var codeBox = panel.find(".debug-code")
    var inner = panel.find(".debug-code-inner")
    var marks = panel.find(".debug-marks")
    var empty = panel.find(".debug-empty")
    var where = panel.find(".debug-where")
    var log = panel.find(".debug-log")
    var follow = panel.find("#id-debug-follow")
    var enabled = prefs.get("webwigo-debug-panel", "off") === "on"
    var reader = null
    var rendered = false
    var lineCount = 0
    var playing = false
    var lastText = ""

    function visible() {
      return enabled && !compact.matches
    }

    function setHeight(height) {
      height = Math.round(Math.max(120, Math.min(window.innerHeight * 0.6, height)))
      document.documentElement.style.setProperty("--webwigo-debug-height", height + "px")
      return height
    }

    function showLine(line) {
      codeBox.scrollTop(Math.max(0, (line - 3) * LINE))
    }

    // "Ran lines 142 to 146", or for code that jumps around, where it started.
    function describe(lines) {
      var low = Math.min.apply(null, lines)
      var high = Math.max.apply(null, lines)
      if (low === high)
        return "Ran line " + low
      if (high - low < lines.length + 3)
        return "Ran lines " + low + " to " + high
      return "Ran " + lines.length + " lines, starting at line " + lines[0]
    }

    function mark(lines) {
      marks.empty()
      if (!lines.length || !rendered)
        return
      var sorted = lines.slice().sort(function(a, b) { return a - b })
      var start = sorted[0]
      var previous = start
      var runs = []
      sorted.slice(1).concat(Infinity).forEach(function(line) {
        if (line === previous + 1) {
          previous = line
          return
        }
        runs.push([start, previous])
        start = previous = line
      })
      runs.forEach(function(run) {
        $("<div>").css({ top: (run[0] - 1) * LINE, height: (run[1] - run[0] + 1) * LINE }).appendTo(marks)
      })
      where.text("Last " + describe(lines).replace(/^R/, "r"))
      if (follow.prop("checked"))
        showLine(lines[0])
    }

    function render() {
      if (rendered || !visible())
        return
      marks.empty()
      where.text("")
      if (!reader) {
        inner.prop("hidden", true)
        empty.prop("hidden", false).text(mRDR.getReader() ?
          "This cartridge is compiled, so its code can't be shown. The log still works." :
          "Load a cartridge to see its code here.")
        return
      }
      var code = String(reader.getCode()).replace(/\r\n?/g, "\n")
      lineCount = code.split("\n").length
      var numbers = ""
      for (var line = 1; line <= lineCount; line++)
        numbers += line + "\n"
      panel.find(".debug-gutter").text(numbers)
      panel.find(".debug-source").html(highlight(code))
      empty.prop("hidden", true)
      inner.prop("hidden", false)
      codeBox.scrollTop(0)
      rendered = true
    }

    function addLog(message, kind) {
      var text = String(message).replace(/^LUAVM\.ERROR: lua_pcall = /, "Error: ")
      // The runtime reports a failed command twice.
      if (/^Error: /.test(lastText) && text === lastText.slice(7))
        return $()
      lastText = text
      var atBottom = log[0].scrollTop + log[0].clientHeight >= log[0].scrollHeight - 4
      var item = $("<li>").addClass(kind || (/error/i.test(text) ? "debug-error" : /^\[\d+\]/.test(text) ? "debug-event" : ""))
      $("<time>").text(new Date().toTimeString().slice(0, 8)).appendTo(item)
      var match = /cartridge\.lua:(\d+)/.exec(text)
      if (kind === "debug-ran" || match) {
        $("<button>", { type: "button", text: text }).data("line", match ? Number(match[1]) : 0).appendTo(item)
      } else {
        $("<span>").text(text).appendTo(item)
      }
      log.append(item)
      while (log.children().length > MAX_LOG)
        log.children().first().remove()
      if (atBottom)
        log[0].scrollTop = log[0].scrollHeight
      return item
    }

    function apply() {
      var show = visible()
      toggle.attr("aria-pressed", enabled)
      panel.prop("hidden", !show)
      engine.setTrace(show)
      document.documentElement.classList.toggle("webwigo-debug-open", show)
      if (show) {
        setHeight(Number(prefs.get("webwigo-debug-height", 220)))
        render()
      }
    }

    toggle.on("click", function(event) {
      event.stopPropagation()
      enabled = !enabled
      prefs.set("webwigo-debug-panel", enabled ? "on" : "off")
      apply()
    })
    panel.find(".debug-close").on("click", function() {
      enabled = false
      prefs.set("webwigo-debug-panel", "off")
      apply()
      toggle.closest(".dropdown").find(".dropdown-toggle").trigger("focus")
    })
    compact.addEventListener("change", apply)

    log.on("click", "button", function() {
      var line = $(this).data("line")
      var lines = $(this).data("lines")
      if (!rendered || !(line || lines))
        return
      follow.prop("checked", false)
      if (lines) {
        mark(lines)
        showLine(lines[0])
      } else {
        marks.empty().append($("<div>", { "class": "debug-mark-error" }).css({ top: (line - 1) * LINE, height: LINE }))
        where.text("Showing line " + line)
        showLine(line)
      }
    })

    // Keep commands only in memory for this cartridge. The slot after the
    // newest entry holds the unfinished line while browsing older commands.
    var form = panel.find(".debug-run")
    var input = form.find("input")
    var recall = form.find(".recall")
    var previous = recall.find("button").first()
    var next = recall.find("button").last()
    var commands = []
    var index = 0
    var draft = ""

    function updateHistory() {
      previous.prop("disabled", index === 0)
      next.prop("disabled", index === commands.length)
      recall.prop("hidden", !commands.length)
    }

    function browse(step) {
      if (index === commands.length) draft = input.val()
      index = Math.max(0, Math.min(commands.length, index + step))
      var text = index === commands.length ? draft : commands[index]
      input.val(text)
      input[0].focus({ preventScroll: true })
      input[0].setSelectionRange(text.length, text.length)
      updateHistory()
    }

    previous.on("click", function() { browse(-1) })
    next.on("click", function() { browse(1) })
    input[0].addEventListener("keydown", function(event) {
      if (!commands.length || event.isComposing || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey)
        return
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return
      event.preventDefault()
      event.stopPropagation()
      browse(event.key === "ArrowUp" ? -1 : 1)
    })

    form.on("submit", function(event) {
      event.preventDefault()
      var command = input.val().trim()
      if (!command)
        return
      if (commands[commands.length - 1] !== command) commands.push(command)
      if (commands.length > 60) commands.shift()
      index = commands.length
      draft = ""
      updateHistory()
      addLog("> " + command, "debug-command")
      if (playing)
        engine.evaluate(command)
      else
        addLog("Play the cartridge before running Lua commands.")
      input.val("")
    })

    var handle = panel.find(".debug-resize")
    handle.on("pointerdown", function(event) {
      event.preventDefault()
      var height = panel.outerHeight()
      var startY = event.clientY
      function move(moveEvent) {
        height = setHeight(panel.outerHeight() + (startY - moveEvent.clientY))
        startY = moveEvent.clientY
      }
      function up() {
        $(document).off("pointermove", move).off("pointerup pointercancel", up)
        prefs.set("webwigo-debug-height", height)
      }
      $(document).on("pointermove", move).on("pointerup pointercancel", up)
    }).on("keydown", function(event) {
      if (event.key !== "ArrowUp" && event.key !== "ArrowDown")
        return
      event.preventDefault()
      prefs.set("webwigo-debug-height", setHeight(panel.outerHeight() + (event.key === "ArrowUp" ? 24 : -24)))
    })

    mRDR.on("evt-gwx-loaded", function(gwx) {
      commands = []
      index = 0
      draft = ""
      input.val("")
      updateHistory()
      reader = gwx.canSeeCode() ? gwx : null
      rendered = false
      log.empty()
      addLog("Cartridge loaded")
      render()
    })
    engine.on("log", addLog)
    mEMU.on("evt-emu-cartridge-playing", function() { playing = true })
    mEMU.on("evt-emu-stopped evt-emu-started", function() { playing = false })
    mEMU.on("evt-emu-error", function(message) { addLog(message, "debug-error") })
    engine.on("trace", function(entries) {
      if (!reader || !visible()) return
      const lines = []
      for (const entry of entries) {
        if (reader.isMainSource(entry.file)) lines.push(entry.line)
        else addLog(entry.file + ":" + entry.line)
      }
      if (!visible() || !lines.length)
        return
      var key = lines.join(",")
      var last = log.children().last()
      if (last.hasClass("debug-ran") && last.data("key") === key) {
        // A timer or a walk repeats the same code, so count it instead of flooding the log.
        var times = last.data("times") + 1
        last.data("times", times).attr("data-times", "\u00d7" + times)
      } else {
        addLog(describe(lines), "debug-ran")
          .data({ key: key, times: 1 }).find("button").data("lines", lines)
      }
      mark(lines)
    })

    apply()
  }
})
