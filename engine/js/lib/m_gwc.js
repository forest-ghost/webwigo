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

define([
  "lib/m_gwx",
  "lib/m_text",
  "lib/m_luachunk",
  "lib/m_fdl"
], function(mGWX, decodeByteString, normalizeChunk, fdlToWav) {

  var _wURL = window.webkitURL || window.mozURL || window.URL

  // object type
  var OBJTYP_LUA =  0
  var OBJTYP_BMP =  1
  var OBJTYP_PNG =  2
  var OBJTYP_JPG =  3
  var OBJTYP_GIF =  4
  var OBJTYP_WAV = 17
  var OBJTYP_MP3 = 18
  var OBJTYP_FDL = 19
  var OBJTYP_OGG = 21

  var _objtyp = []

  function _seek(hdlr, offt) {
    hdlr.offt = offt
    return hdlr
  }

  function _read(hdlr, type, size) {
    var data
    var offt = hdlr.offt
    var view = hdlr.view
    switch(type) {
    case "i8" : data = view.getInt8   (offt      ); hdlr.offt += 1; break
    case "u8" : data = view.getUint8  (offt      ); hdlr.offt += 1; break
    case "i16": data = view.getInt16  (offt, true); hdlr.offt += 2; break
    case "u16": data = view.getUint16 (offt, true); hdlr.offt += 2; break
    case "i32": data = view.getInt32  (offt, true); hdlr.offt += 4; break
    case "u32": data = view.getUint32 (offt, true); hdlr.offt += 4; break
    case "u64": data = _read(hdlr, "u32") << 32 | _read(hdlr, "u32"); break
    case "f32": data = view.getFloat32(offt, true); hdlr.offt += 4; break
    case "f64": data = view.getFloat64(offt, true); hdlr.offt += 8; break
    case "sz0":
      data  = ""
      var c = _read(hdlr, "u8")
      while(c > 0) {
        data = data + String.fromCharCode(c)
        c    = _read(hdlr, "u8")
      }
      data = decodeByteString(data)
      break;
    case "buf":
      if (size > view.byteLength - offt)
        throw new RangeError("Incomplete GWC object")
      data = hdlr.data.subarray(offt, offt+size)
      hdlr.offt += size
      break
    default:
      throw "_read(): unkown type ="+type
    }
    return data
  }

  function _signature_check(hdlr) {
    var signature = [
    //             C   A   R   T
      0x02, 0x0a, 67, 65, 82, 84, 0x0
    ]
    hdlr.offt = 0
    for (let i = 0; i < signature.length; i++) {
      if (_read(hdlr, "u8") !== signature[i])        return "ERR_BAD_SIGNATURE"
    }
    return ""
  }

  function _read_objlst(hdlr) {
    hdlr.p_objects = []
    hdlr.n_objects = _read(hdlr, "u16")
    if (hdlr.n_objects == 0)
      return "ERR_LUA_CHUNK_NOT_FOUND"
    for(var i = 0 ; (i < hdlr.n_objects) ; i++) {
      hdlr.p_objects.push({
        oid: _read(hdlr, "u16"),
        off: _read(hdlr, "u32"),
        typ: undefined         ,
        buf: undefined         ,
        siz: undefined
      })
    }
    return ""
  }

  function _read_header(hdlr) {
    hdlr.headerlen = _read(hdlr, "u32")
    hdlr.lat       = _read(hdlr, "f64")
    hdlr.lng       = _read(hdlr, "f64")
    hdlr.alt       = _read(hdlr, "f64")
    hdlr.date      = _read(hdlr, "u64")
    hdlr.oid_img   = _read(hdlr, "i16")
    hdlr.oid_ico   = _read(hdlr, "i16")
    hdlr.cart_type = _read(hdlr, "sz0")
    hdlr.user_name = _read(hdlr, "sz0")
    hdlr.playerid  = _read(hdlr, "u64")
    hdlr.cart_name = _read(hdlr, "sz0")
    hdlr.cart_uuid = _read(hdlr, "sz0")
    hdlr.cart_desc = _read(hdlr, "sz0")
    hdlr.startdesc = _read(hdlr, "sz0")
    hdlr.version   = _read(hdlr, "sz0")
    hdlr.author    = _read(hdlr, "sz0")
    hdlr.company   = _read(hdlr, "sz0")
    hdlr.targetdev = _read(hdlr, "sz0")
    hdlr.unlocklen = _read(hdlr, "u32")
    hdlr.unlockcod = _read(hdlr, "sz0")
    return ""
  }

  function _typ2ext(typ) {
    var v = _objtyp[typ]
    if (v == undefined)
      return "unk"+typ
    return v.ext
  }

  function _typ2mim(typ) {
    var v = _objtyp[typ]
    if (v == undefined)
      return "application/octet-stream"
    return v.mim
  }

  function _filename(obj) {
    return obj.oid+"."+_typ2ext(obj.typ)
  }

  // Only Lua and resource identities cross into Foundation's WASM heap. The UI
  // resolves media IDs against the original local Blob, including after an offline restore.
  async function indexCartridge(blob, hdlr, coverOnly = false) {
    async function bytes(start, end) {
      if (start < 0 || end < start || end > blob.size) throw new RangeError("Incomplete GWC")
      return new Uint8Array(await blob.slice(start, end).arrayBuffer())
    }
    const prefix = await bytes(0, 9)
    hdlr.view = new DataView(prefix.buffer)
    if (_signature_check(hdlr)) throw new Error("ERR_BAD_SIGNATURE")
    const count = hdlr.view.getUint16(7, true)
    if (!count) throw new Error("ERR_LUA_CHUNK_NOT_FOUND")
    const directoryEnd = 9 + 6 * count
    const directory = await bytes(0, directoryEnd)
    hdlr.view = new DataView(directory.buffer)
    hdlr.offt = 7
    _read_objlst(hdlr)
    const objects = hdlr.p_objects
    const ids = new Set(objects.map(obj => obj.oid))
    const positions = [...new Set(objects.map(obj => obj.off))].sort((a,b) => a-b)
    if (ids.size !== count || !ids.has(0) || positions[0] < directoryEnd + 4 || positions.at(-1) >= blob.size)
      throw new Error("Invalid GWC directory")
    const ends = new Map(positions.map((at, i) => [at, positions[i+1] ?? blob.size]))
    const header = await bytes(directoryEnd, positions[0])
    hdlr.view = new DataView(header.buffer)
    hdlr.offt = 0
    _read_header(hdlr)
    delete hdlr.view

    async function indexObject(obj) {
      const end = ends.get(obj.off)
      const size = obj.oid === 0 ? 4 : 9
      const record = await bytes(obj.off, Math.min(end, obj.off + size))
      if (obj.oid && record[0] === 0) {
        obj.record = new Uint8Array(1)
        return
      }
      if (record.length !== size) throw new RangeError("Short GWC record")
      const view = new DataView(record.buffer)
      obj.typ = obj.oid ? view.getUint32(1, true) : OBJTYP_LUA
      obj.siz = view.getUint32(size - 4, true)
      obj.start = obj.off + size
      if (obj.siz > end - obj.start) throw new RangeError("Incomplete GWC resource")
      if (obj.oid === 0) obj.lua = await bytes(obj.start, obj.start + obj.siz)
      else view.setUint32(5, 0, true)
      obj.record = record
    }
    if (coverOnly) {
      // A saved welcome only needs the header and the single poster record.
      const cover = objects.find(obj => obj.oid && obj.oid === hdlr.oid_img)
      if (cover) await indexObject(cover)
      const type = cover && _typ2mim(cover.typ)
      const image = cover?.siz && type.startsWith("image/")
        ? blob.slice(cover.start, cover.start + cover.siz, type) : null
      return {name:hdlr.cart_name, image}
    }
    for (let i = 0; i < objects.length; i += 32)
      await Promise.all(objects.slice(i, i + 32).map(indexObject))

    const lua = objects.find(obj => obj.oid === 0)
    const length = objects.reduce((n, obj) => n + obj.record.length, directoryEnd + header.length + lua.lua.length)
    const engine = new Uint8Array(length)
    engine.set(directory)
    engine.set(header, directoryEnd)
    const view = new DataView(engine.buffer)
    let at = directoryEnd + header.length
    // Foundation requires resource zero first in its resource array.
    const ordered = [lua, ...objects.filter(obj => obj !== lua)]
    ordered.forEach((obj, i) => {
      view.setUint16(9 + 6*i, obj.oid, true)
      view.setUint32(11 + 6*i, at, true)
      engine.set(obj.record, at)
      at += obj.record.length
      if (obj === lua) { engine.set(lua.lua, at); at += lua.lua.length }
      delete obj.record
    })
    hdlr.engine = engine
    hdlr.blob = blob
    hdlr.byId = new Map(objects.map(obj => [obj.oid, obj]))
    hdlr.byName = new Map(objects.map(obj => [_filename(obj), obj]))
    const code = normalizeChunk(lua.lua)
    delete lua.lua
    return code
  }

  var mGWC = mGWX.extend({

    _hdlr: {
      data     : undefined,
      view     : undefined,
      offt     : 0        ,

      n_objects: undefined,
      p_objects: []       ,
      headerlen: undefined,
      lat      : undefined,
      lng      : undefined,
      alt      : undefined,
      date     : undefined,
      oid_img  : undefined,
      oid_ico  : undefined,
      cart_type: undefined,
      user_name: undefined,
      cart_name: undefined,
      cart_uuid: undefined,
      cart_desc: undefined,
      startdesc: undefined,
      version  : undefined,
      author   : undefined,
      company  : undefined,
      targetdev: undefined,
      unlocklen: undefined,
      unlockcod: undefined,
      playerid : undefined
    },

    init: function() {
      this._hdlr = { p_objects: [] }
      if (_objtyp.length == 0) {
        _objtyp[OBJTYP_LUA] = { ext: "lua", mim: "text/plain" }
        _objtyp[OBJTYP_BMP] = { ext: "bmp", mim: "image/bmp"  }
        _objtyp[OBJTYP_PNG] = { ext: "png", mim: "image/png"  }
        _objtyp[OBJTYP_JPG] = { ext: "jpg", mim: "image/jpeg" }
        _objtyp[OBJTYP_GIF] = { ext: "gif", mim: "image/gif"  }
        _objtyp[OBJTYP_WAV] = { ext: "wav", mim: "audio/wav"  }
        _objtyp[OBJTYP_MP3] = { ext: "mp3", mim: "audio/mpeg" }
        _objtyp[OBJTYP_FDL] = { ext: "fdl", mim: "application/octet-stream" }
        _objtyp[OBJTYP_OGG] = { ext: "ogg", mim: "audio/ogg"  }
      }
    },

    _read: function(blob, name, cb_onSuccess, cb_onError) {
      indexCartridge(blob, this._hdlr).then(code => {
        this._code = code
        this._name = name
        cb_onSuccess(this)
      }, error => cb_onError(error.message || "ERR_SHORT_FILE"))
    },

    preview: function(file) {
      return indexCartridge(file, {}, true)
    },

    canSeeCode: function() {
      return false
    },

    getMediaData: function(id, cb_onSuccess) {
      const h = this._hdlr
      const obj = typeof id === "string" ? h.byName.get(id) : h.byId.get(id)
      if (!obj || !obj.oid || obj.start === undefined || h.disposed) { cb_onSuccess(""); return }
      if (obj.buf !== undefined) { cb_onSuccess(obj.buf); return }
      const slice = h.blob.slice(obj.start, obj.start + obj.siz, _typ2mim(obj.typ))
      if (obj.typ !== OBJTYP_FDL) {
        obj.buf = _wURL.createObjectURL(slice)
        cb_onSuccess(obj.buf)
        return
      }
      // Conversion is asynchronous. Share one conversion and discard a late result
      // if the player has already opened a different cartridge.
      obj.pending ??= slice.arrayBuffer().then(data => {
        const wav = fdlToWav(new Uint8Array(data))
        return obj.buf = wav && !h.disposed ? _wURL.createObjectURL(wav) : ""
      }).catch(() => "")
      obj.pending.then(url => cb_onSuccess(h.disposed ? "" : url))
    },

    getMediasList: function() {
      var r = []
      for(var i = 0 ; i < this._hdlr.n_objects ; i++)
        r.push(_filename(this._hdlr.p_objects[i]))
      return r
    },

    dispose: function() {
      this._hdlr.disposed = true
      this._hdlr.p_objects.forEach(function(object) {
        if (typeof object.buf === "string" && object.buf)
          _wURL.revokeObjectURL(object.buf)
      })
    },

    canSeeMedias: function() {
      return false
    },

    canSeeHiddenZones: function() {
      return false
    },

    getCartMetaData: function() {
      function isPlayAnywhere(hdlr) {
        return ((hdlr.lat == 360) && (hdlr.lng == 360))
      }
      function getStartLocation(hdlr) {
        if (isPlayAnywhere(hdlr))
          return undefined
        return { lat: hdlr.lat, lng: hdlr.lng }
      }
      return {
        media    : this._hdlr.oid_img  ,
        name     : this._hdlr.cart_name,
        activity : this._hdlr.cart_type,
        version  : this._hdlr.version  ,
        author   : this._hdlr.author   ,
        player   : this._hdlr.user_name,
        company  : this._hdlr.company  ,
        desc     : this._hdlr.cart_desc,
        locdesc  : this._hdlr.startdesc,
        locless  : isPlayAnywhere  (this._hdlr),
        location : getStartLocation(this._hdlr)
      }
    },

    getEngineBytes: function() {
      return this._hdlr.engine
    },

    getCartridgeBlob: function() {
      return this._hdlr.blob
    },

    getFileName: function() {
      return this._name
    },

    getCartType: function() {
      return this.TYPE_GWC
    },

    getPlayerName: function() {
      return this._hdlr.user_name
    }
  })

  return mGWC
});
