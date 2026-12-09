// TEMPORARY: top bar shade preview (A/B/C). Remove once a shade is picked.
(function () {
  var root = document.documentElement, KEY = "webwigo-bar-preview"
  var q = (location.search.match(/[?&]bar=([a-z]+)/) || [])[1]
  var pick = q || localStorage.getItem(KEY) || "b"
  function set(v) {
    pick = v
    if (v === "now") root.removeAttribute("data-bar"); else root.setAttribute("data-bar", v)
    try { localStorage.setItem(KEY, v) } catch (e) {}
    var bs = document.querySelectorAll("#bar-preview [data-v]")
    for (var i = 0; i < bs.length; i++) bs[i].setAttribute("aria-pressed", bs[i].getAttribute("data-v") === v)
  }
  set(pick)
  document.addEventListener("DOMContentLoaded", function () {
    var box = document.createElement("div")
    box.id = "bar-preview"
    box.innerHTML = '<button data-v="now">Now</button><button data-v="a">A</button><button data-v="b">B</button><button data-v="c">C</button><button class="x" title="Hide switcher">&times;</button>'
    box.addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return
      if (b.className === "x") box.remove(); else set(b.getAttribute("data-v"))
    })
    document.body.appendChild(box)
    set(pick)
  })
})()
