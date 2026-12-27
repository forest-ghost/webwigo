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
  "text!app/tpl/load.html",
  "lib/m_rdr",
  "lib/m_url",
  "app/app0"
], function(T, mRDR, mURL, App) {

  var _handle = undefined
  var _params = undefined
  var loadErrors = {
    ERR_CART_URL_NOT_FOUND: "The shared link is missing a cartridge address.",
    ERR_CART_TYPE_NOT_FOUND: "The shared link is missing the cartridge file type.",
    ERR_INVALID_CART_URL: "The shared link does not contain a valid cartridge address.",
    ERR_CART_URL_MUST_USE_HTTPS: "Use an HTTPS address in a shared cartridge link.",
    ERR_CARTRIDGE_TOO_LARGE: "The cartridge exceeds the file or expanded archive size limit.",
    ERR_GWZ_OR_GWC_OR_LUA_FILE_EXPECTED: "Choose a .gwc, .gwz, or .lua cartridge file.",
    ERR_CARTRIDGE_UNZIP: "This GWZ could not be opened as a ZIP archive.",
    ERR_LUA_SOURCE_NOT_FOUND: "This GWZ does not contain a Lua source file.",
    ERR_CARTRIDGE_NAME_NOT_FOUND: "No Wherigo cartridge was found in the Lua source.",
    ERR_MULTIPLE_CARTRIDGES: "This GWZ contains more than one cartridge source. Keep one cartridge entry point per archive.",
    ERR_BAD_SIGNATURE: "This file does not have a valid GWC header.",
    ERR_SHORT_FILE: "This GWC is incomplete or has an invalid object table.",
    ERR_LUA_CHUNK_NOT_FOUND: "This GWC does not contain a cartridge program.",
    ERR_LUA_CHUNK_FORMAT: "This GWC uses a Lua bytecode format WebWigo does not support.",
    ERR_LUA_CHUNK_INVALID: "The compiled Lua program in this GWC is incomplete or invalid.",
    ERR_UNKNOWN_ERROR: "The browser could not read the cartridge file.",
    ERR_FILE_NOT_FOUND: "The server could not find the cartridge.",
    ERR_READ_ERROR: "The server could not return the cartridge.",
    ERR_UNEXPECTED_ERROR: "The browser could not download the cartridge.",
    ERR_READ_TIMEOUT: "Downloading the cartridge took too long."
  }

  function isURI() {
    return (typeof _handle == "string")
  }

  var ViewLoad = Backbone.View.extend({
    el        : $("#id-tab-load-toaster"),
    template  : _.template(T),
    initialize: function() {
      this.render()
      var that = this
      $("#id-load-loc-inp").on("change", function() {
        that._load()
      })

      // The panel has no close button of its own: a tap or click anywhere
      // else, or Escape, puts it away. A cartridge loading from a link stays.
      var dismiss = function(event) {
        if (document.getElementById("problem-report")?.open) return
        if (!that.$el.is(":visible") || $("#id-load-rem").is(":visible"))
          return
        if (event.type === "keydown" ? event.key !== "Escape"
            : $(event.target).closest("#id-tab-load-toaster, #id-tab-btn-load, #id-load-another, [data-shortcut='#id-tab-btn-load']").length)
          return
        that.hide()
      }
      document.addEventListener("pointerdown", dismiss, true)
      document.addEventListener("keydown", dismiss, true)

      // fullpage plugin event: section leave
      this.listenTo(App, "evt-app-on-section-leave", function() {
        this.hide()
      })

      // cartridge reader event: loaded
      this.listenTo(mRDR, "evt-gwx-loaded", function(gwx) {
        window.playerReport?.loaded(gwx.getCartType() === gwx.TYPE_GWC ? gwx.getCartMetaData() : null)
        var done = this.pending
        this.pending = null
        if (done) done()
        var that = this
        _.delay(function() {
          that.hide()
        }, (isURI() ? 3000 : 0))
      })
    },
    render: function() {
      this.$el.html(this.template())
      // startup.js adds the type iOS needs for its Files picker.
      this.$("#id-load-loc-inp").attr("accept", window.webwigoCartridgeTypes)
      return this
    },
    load: function(uri) {
      if (uri) {
        _params = mURL.parse(uri)
        this.show(true)
        if (_params.error) {
          window.playerReport?.begin()
          window.playerReport?.failure("Cartridge link")
          $("#id-load-err-msg").text(loadErrors[_params.error] || loadErrors.ERR_UNEXPECTED_ERROR)
          $("#id-load-err"    ).show()
        } else {
          _handle = uri
          var that = this
          _.delay(function() {
            that._read()
          }, 1000)
        }
      }
    },
    // Open the browser's file chooser without showing the load panel.
    choose: function() {
      $("#id-load-loc-inp").trigger("click")
    },
    loadFile: function(file, done) {
      $("#id-load-err").hide()
      _handle = file
      this._read(done)
    },
    reload: function() {
      $("#id-load-err").hide()
      this._read()
    },
    toggle: function() {
      if (this.$el.is(":visible"))
        this.hide()
      else
        this.show(false)
    },
    show: function(remote) {
      $("#id-load-err").hide()
      if (remote) {
        $("#id-load-msg").html("Loading cartridge from online provider")
        $("#id-load-rem").show()
        $("#id-load-loc").hide()

        if (_params.cart_provider_name == undefined)
          _params.cart_provider_name = "server"

        if (_params.cart_name == undefined)
          _params.cart_name = "cartridge"

        $("#id-load-rem-src").text(_params.cart_provider_name)
        $("#id-load-rem-nam").text(_params.cart_name)
        $("#id-load-rem-typ").text(_params.cart_type)
      } else {
        $("#id-load-msg").html("Choose a Wherigo cartridge")
        $("#id-load-rem").hide()
        $("#id-load-loc").show()
      }
      this.$el.show()
    },
    hide: function() {
      this.$el.hide()
    },
    _read: function(done) {
      if (this.pending) this.pending("Load superseded")
      this.pending = done
      if (_handle != undefined) {
        var that = this
        window.playerReport?.begin()
        mRDR.read(
          _handle,
          // onProgress
          function(val) {
            $("#id-load-inf-rcv").html(val)
          },
          // onStatus
          function(msg) {
            var $id = $("#id-load-inf-msg")
            var sep = ""
            if ($id.html())
              sep = ", "
            $id.append(sep+msg)
            $("#id-load-inf").show()
          },
          // onError
          function(msg) {
            if (isURI()) {
              $("#id-load-rem").hide()
              $("#id-load-inf").hide()
            }
            _handle = mRDR.getHandle()
            var code = String(msg).split("(")[0]
            const known = Object.hasOwn(loadErrors, code)
            window.playerReport?.loadFailure(known ? loadErrors[code] : "Read cartridge", known ? code : "")
            if (done) {
              that.pending = null
              done(loadErrors[code] || String(msg))
              return
            }
            // A file chosen from the start card or dropped on the map has no open panel.
            if (!that.$el.is(":visible"))
              that.show(false)
            $("#id-load-err-msg").text(loadErrors[code] || msg)
            $("#id-load-err"    ).show()
          }
        )
      }
    },
    _load: function() {
      $("#id-load-err").hide()
      var inputfile = $("#id-load-loc-inp")
      _handle = inputfile[0].files[0]
      inputfile.replaceWith(inputfile = inputfile.clone(true))
      this._read()
    }
  });

  // singleton
  var _instance;
  return function getViewLoad() {
    return (_instance = (_instance || new ViewLoad()))
  }
});
