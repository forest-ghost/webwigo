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

// "Scroll for more" for every emulator screen that scrolls as a whole: lists,
// details and inputs. Messages and the poster screen scroll an inner body and
// carry their own cue (lib/m_gui).
define([], function() {

  return function setupScrollCue(panel) {
    var screen = document.getElementById("id-emul")
    var cue = $('<div class="wig-scroll-cue" aria-hidden="true" hidden><span><i class="fa fa-chevron-down"></i> Scroll for more</span></div>').appendTo(panel)[0]
    var queued = false

    function update() {
      queued = false
      var own = $(screen).children("#id-splashscreen, #id-messagebox").not("[hidden]").length
      var cut = !own && screen.offsetHeight > 0 &&
        screen.scrollHeight - screen.scrollTop - screen.clientHeight > 8
      if (cut) {
        var outer = panel[0].getBoundingClientRect()
        var inner = screen.getBoundingClientRect()
        cue.style.bottom = Math.max(0, outer.bottom - inner.bottom) + "px"
      }
      if (cue.hidden === cut)
        cue.hidden = !cut
    }

    function schedule() {
      if (!queued) {
        queued = true
        requestAnimationFrame(update)
      }
    }

    screen.addEventListener("scroll", schedule, { passive: true })
    screen.addEventListener("load", schedule, true)
    new ResizeObserver(schedule).observe(screen)
    new MutationObserver(schedule).observe(screen, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] })
    new MutationObserver(schedule).observe(panel[0], { attributes: true, attributeFilter: ["class", "style"] })
    schedule()
  }
})
