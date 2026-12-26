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

define(["lib/m_rdr", "lib/m_field", "lib/m_fdl"], function(reader, readField, fdlToWav) {
  const _this = {}
  const _audio = new Audio()
  let _audioRequest
  let source
  const types = {
    BMP: "image/bmp", PNG: "image/png", JPG: "image/jpeg", GIF: "image/gif",
    MP3: "audio/mpeg", WAV: "audio/wav", OGG: "audio/ogg"
  }

  _this.useSourceMedia = function(worker) {
    source = { worker, assets: new Map(), urls: [] }
  }

  _this.Reset = function() {
    _this.StopAudio()
    if (source) source.urls.forEach(url => URL.revokeObjectURL(url))
    source = undefined
    _this.trigger("evt-wig-reset")
  }

  async function resolve(session, id) {
    const asset = await session.worker.run("source-media", undefined, 0, 0, 0, 0, String(id))
    if (source !== session || !asset.data || !(types[asset.type] || asset.type === "FDL")) return
    const bytes = Uint8Array.from(atob(asset.data), c => c.charCodeAt(0))
    const blob = asset.type === "FDL" ? fdlToWav(bytes) : new Blob([bytes], { type: types[asset.type] })
    if (!blob) return
    const url = URL.createObjectURL(blob)
    session.urls.push(url)
    return { url, name: asset.name, field: asset.type === "PNG" ? readField(bytes) : undefined }
  }

  function media(id, done) {
    const cartridge = reader.getReader()
    // GWC uses its original reader. Archive posters are previewed by filename
    // before Play, but in-game resources must use the Engine's object IDs.
    if (cartridge.getCartType() === cartridge.TYPE_GWC || typeof id === "string") {
      cartridge.getMediaData(id, done)
      return
    }
    const session = source
    if (!session || !Number.isInteger(id) || id <= 0) return done("")
    if (!session.assets.has(id)) {
      session.assets.set(id, resolve(session, id).catch(error => {
        if (session === source) console.warn("Could not load cartridge media", id, error.message)
      }))
    }
    session.assets.get(id).then(asset => {
      if (source === session && asset) done(asset.url, asset.field, asset.name)
      else done("")
    })
  }

  _this.getImage = media

  function updateAudioToggle() {
    var blocked = _audioRequest && _audioRequest.blocked
    var enabled = !_audio.muted && !blocked
    $("#id-webwigo-audio-toggle")
      .attr("aria-pressed", String(enabled))
      .attr("title", blocked ? "Enable cartridge sound" : enabled ? "Turn sound off" : "Turn sound on")
      .find("i").toggleClass("fa-volume-up", enabled).toggleClass("fa-volume-off", !enabled)
  }

  $("#id-webwigo-audio-toggle").on("click", function(event) {
    event.stopPropagation()
    if (_audioRequest && _audioRequest.blocked) {
      _audio.muted = false
      playAudio(_audioRequest)
    } else {
      _audio.muted = !_audio.muted
      updateAudioToggle()
    }
  })

  function playAudio(request) {
    // On iPhone, ambient game sounds follow Silent Mode. Media playback can bypass it.
    try {
      const session = navigator.audioSession
      if (session && session.type === "auto") session.type = "ambient"
    } catch {
      // Keep normal playback if the browser restricts audio session changes.
    }
    _audio.play().then(function() {
      if (_audioRequest === request) {
        request.blocked = false
        updateAudioToggle()
      }
    }).catch(function(error) {
      if (_audioRequest !== request)
        return
      request.blocked = error.name === "NotAllowedError"
      updateAudioToggle()
      if (!request.blocked)
        console.warn("Cartridge audio could not play:", error.message)
    })
  }

  _this.StopAudio = function() {
    _audioRequest = undefined
    updateAudioToggle()
    if (_audio.hasAttribute("src")) {
      _audio.pause()
      _audio.removeAttribute("src")
      _audio.load()
    }
  }

  _this.PlayAudio = function(id) {
    _this.StopAudio()
    var request = {}
    _audioRequest = request
    media(id, function(url) {
      if (!url || request !== _audioRequest) return
      _audio.src = url
      playAudio(request)
    })
  }

  return _.extend(_this, Backbone.Events)
})
