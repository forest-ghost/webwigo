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

define(["lib/m_rdr", "lib/m_engine", "lib/m_wig", "lib/m_gps", "lib/m_gui", "lib/m_map"],
function(reader, engine, wig, gps, gui, map) {
  const player = _.extend({}, Backbone.Events)
  let run

  player.isPlaying = () => Boolean(run)

  player.Reset = function() {
    run = undefined
    engine.stop()
    gps.SetPlaying(false)
    wig.Reset()
    map.Reset()
    gui.Reset()
  }

  player.Start = function() {
    player.Reset()
    const cartridge = reader.getReader()
    const meta = cartridge.getCartMetaData()
    if (!meta.locless && meta.location) map.Start(meta.location)
    gui.ShowSplashScreen(cartridge)
    player.trigger("evt-emu-started")
  }

  player.Stop = function() {
    player.Reset()
    player.trigger("evt-emu-stopped")
  }

  player.Play = async function() {
    const cartridge = reader.getReader()
    if (!cartridge || run) return
    window.playerReport?.action("Play")
    const request = {}
    run = request
    gui.SetStarting(true)
    player.trigger("evt-emu-starting")

    function failed(error) {
      if (run !== request) return
      window.playerReport?.failure("Cartridge runtime", error)
      const message = error.message || String(error)
      player.Start()
      player.trigger("evt-emu-error", message)
      gui.ShowRuntimeNotice("error", message, cartridge.getCartType() === cartridge.TYPE_SRC)
    }

    try {
      await engine.start(cartridge, failed)
      if (run !== request) return
      gps.SetPlaying(true)
      gui.HideSplashScreen()
      player.trigger("evt-emu-cartridge-playing")
    } catch (error) {
      failed(error)
    } finally {
      if (run === request) gui.SetStarting(false)
    }
  }

  player.Create = function(container) {
    gui.Create(container)
    player.listenTo(wig, "evt-wig-cartridge-complete", gui.ShowCompletion)
    player.listenTo(gui, "evt-gui-play", player.Play)
  }

  return player
})
