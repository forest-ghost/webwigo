// TEMPORARY: wordmark font preview (Now / 1 Barlow Condensed / 2 Nunito / 3 Inter tighter). Remove once a font is picked.
(function () {
  var root = document.documentElement, KEY = "webwigo-word-preview"
  var q = (location.search.match(/[?&]word=([a-z0-9]+)/) || [])[1]
  var pick = q || localStorage.getItem(KEY) || "now"
  function set(v) {
    pick = v
    if (v === "now") root.removeAttribute("data-word"); else root.setAttribute("data-word", v)
    try { localStorage.setItem(KEY, v) } catch (e) {}
    var bs = document.querySelectorAll("#word-preview [data-v]")
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", bs[i].getAttribute("data-v") === v)
  }
  set(pick)
  document.addEventListener("DOMContentLoaded", function () {
    var box = document.createElement("div")
    box.id = "word-preview"
    box.innerHTML = '<button data-v="now">Now</button><button data-v="1">1 Barlow</button><button data-v="2">2 Nunito</button><button data-v="3">3 Inter tight</button><button class="x" title="Hide switcher">&times;</button>'
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return
      if (b.className === "x") box.remove(); else set(b.getAttribute("data-v"))
    })
    document.body.appendChild(box)
    set(pick)
  })
})()
