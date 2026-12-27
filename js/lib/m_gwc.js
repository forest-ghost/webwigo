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
  "lib/m_fdl",
  "lib/m_field"
], function(mGWX, decodeByteString, normalizeChunk, fdlToWav, readField) {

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

  const mediaTypes = {
    [OBJTYP_LUA]: { ext: "lua", mim: "text/plain" },
    [OBJTYP_BMP]: { ext: "bmp", mim: "image/bmp"  },
    [OBJTYP_PNG]: { ext: "png", mim: "image/png"  },
    [OBJTYP_JPG]: { ext: "jpg", mim: "image/jpeg" },
    [OBJTYP_GIF]: { ext: "gif", mim: "image/gif"  },
    [OBJTYP_WAV]: { ext: "wav", mim: "audio/wav"  },
    [OBJTYP_MP3]: { ext: "mp3", mim: "audio/mpeg" },
    [OBJTYP_FDL]: { ext: "fdl", mim: "application/octet-stream" },
    [OBJTYP_OGG]: { ext: "ogg", mim: "audio/ogg"  }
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
    for(var i = 0 ; i < signature.length ; i++) {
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
  }

  function _filename(obj) {
    const type = mediaTypes[obj.typ]
    return obj.oid + "." + (type ? type.ext : "unk" + obj.typ)
  }

  function _read_objdat(hdlr) {
    // The directory identifies code by record ID, not by slot. Keep every
    // resource offset and the original file, even when media is listed first.
    const entries = hdlr.p_objects
    if (entries[0].oid !== 0) {
      const index = entries.findIndex(entry => entry.oid === 0)
      if (index < 0 || new Set(entries.map(e => e.oid)).size !== entries.length)
        return "ERR_LUA_CHUNK_NOT_FOUND"
      entries.unshift(entries.splice(index, 1)[0])
    }
    for(var i = 0 ; i < hdlr.n_objects ; i++) {
      var obj = hdlr.p_objects[i]
      hdlr.offt = obj.off
      if (i == 0) {
        obj.typ = OBJTYP_LUA
        obj.siz = _read(hdlr, "u32")
        obj.buf = _read(hdlr, "buf", obj.siz)
      } else {
        if (_read(hdlr, "u8")) {
          obj.typ = _read(hdlr, "u32")
          obj.siz = _read(hdlr, "u32")
          var bytes = _read(hdlr, "buf", obj.siz)
          if (obj.typ === OBJTYP_PNG)
            obj.field = readField(bytes)
          obj.buf = obj.typ === OBJTYP_FDL ? bytes :
            _wURL.createObjectURL(new Blob([bytes], { type: mediaTypes[obj.typ]?.mim || "application/octet-stream" }))
        }
      }
    }
    return ""
  }

  var mGWC = mGWX.extend({

    init: function() {
      this._hdlr = { p_objects: [] }
    },

    _read: function(blob, name, cb_onSuccess, cb_onError) {
      var that   = this
      var reader = new FileReader()

      reader.onload = function(evt) {
        that.mediaById = null
        that._hdlr.data = new Uint8Array(evt.target.result)
        that._hdlr.view = new DataView  (evt.target.result)
        that._hdlr.offt = 0

        var err = ""
        try {
          err = _signature_check(that._hdlr)
          if (err !== "") {
            cb_onError(err)
            return
          }
          err = _read_objlst(that._hdlr)
          if (err !== "") {
            cb_onError(err)
            return
          }
          _read_header(that._hdlr)
          err = _read_objdat(that._hdlr)
          if (err !== "") {
            cb_onError(err)
            return
          }
        } catch(e) {
          cb_onError("ERR_SHORT_FILE")
          return
        }
          
        try {
          that._code = normalizeChunk(that._hdlr.p_objects[0].buf)
        } catch(e) {
          cb_onError(e.message)
          return
        }
        that._name = name
        cb_onSuccess(that)
      }
      reader.onerror = function(evt) {
        cb_onError("ERR_UNKNOWN_ERROR("+evt.target.error.code+")")
      }
      reader.readAsArrayBuffer(blob)
    },

    // Foundation expects code first. Give the worker a transferable copy of
    // the exact bytes we validated. Reorder only the directory if necessary.
    getEngineBytes: async function() {
      const bytes = this._hdlr.data.slice()
      const view = new DataView(bytes.buffer)
      if (view.getUint16(9, true) !== 0) {
        this._hdlr.p_objects.forEach((entry, index) => {
          view.setUint16(9 + 6 * index, entry.oid, true)
          view.setUint32(11 + 6 * index, entry.off, true)
        })
      }
      return bytes
    },

    canSeeCode: function() {
      return false
    },

    getMediaData: function(id, cb_onSuccess) {
      const entries = this._hdlr.p_objects
      // Gameplay uses numeric IDs. Index on first use and preserve the first
      // match for old cartridges with duplicate IDs. Strings are filenames.
      let obj
      if (typeof id === "string") {
        obj = entries.find(entry => _filename(entry) === id)
      } else {
        if (!this.mediaById) {
          this.mediaById = new Map()
          for (const entry of entries) {
            if (!this.mediaById.has(entry.oid)) this.mediaById.set(entry.oid, entry)
          }
        }
        obj = this.mediaById.get(id)
      }
      if (!obj) return cb_onSuccess("")
      if (obj.typ === OBJTYP_FDL && obj.buf instanceof Uint8Array) {
        const audio = fdlToWav(obj.buf)
        obj.buf = audio ? _wURL.createObjectURL(audio) : ""
      }
      cb_onSuccess(obj.buf, obj.field)
    },

    getMediasList: function() {
      return this._hdlr.p_objects.map(_filename)
    },

    dispose: function() {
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

    getCartType: function() {
      return this.TYPE_GWC
    },

    getPlayerName: function() {
      return this._hdlr.user_name
    }
  })

  return mGWC
});
