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
  "leaflet",
  "awesomemarkers",
  "custombutton",
  "lib/m_map",
  "lib/m_gps",
  "app/app0"
], function(L, AwesomeMarkers, custombutton, mMAP, mGPS, App) {

  var map    = undefined
  var player = undefined
  var zones  = []
  var basemap
  var locationRequest = 0

  function _mapOnPlayerMoveEnd(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  function _mapOnPlayerMove(event) {
    player.setLatLng(
      mMAP.setPlayerLocation(event.target.getLatLng())
    )
  }

  function centerOnDevice() {
    var request = ++locationRequest
    function showLocationError(message) {
      var status = document.createElement("span")
      status.setAttribute("role", "status")
      status.textContent = message
      L.popup().setLatLng(map.getCenter()).setContent(status).openOn(map)
    }

    if (!navigator.geolocation) {
      showLocationError("Your browser does not provide your location.")
      return
    }

    navigator.geolocation.getCurrentPosition(function(position) {
      if (request === locationRequest)
        map.setView([position.coords.latitude, position.coords.longitude], 16, { animate: false })
    }, function(error) {
      if (request === locationRequest)
        showLocationError(error.code === 1
          ? "Location permission was denied. You can still move around the map."
          : "Could not find your location. You can try again or move around the map.")
    }, { timeout: 10000, maximumAge: 60000 })
  }

  function _mapCreate(div, loc) {
    map = L.map(div, {
      minZoom    : 2,
      maxZoom    : 18,
    })
    map.setView(loc, 2)
    map.setMaxBounds([[-85, -190], [+85, +190]])

    basemap = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>'
    })
    var basemapEnabled = true
    try {
      basemapEnabled = localStorage.getItem("webwigo-basemap") !== "off"
    } catch (error) {
      // Storage can be disabled in a browser profile.
    }
    if (basemapEnabled)
      basemap.addTo(map)
    $("#id-tab-btn-basemap").attr("aria-pressed", basemapEnabled).on("click", function(event) {
      event.stopPropagation()
      basemapEnabled = !basemapEnabled
      $(this).attr("aria-pressed", basemapEnabled)
      if (basemapEnabled)
        basemap.addTo(map)
      else
        map.removeLayer(basemap)
      try {
        localStorage.setItem("webwigo-basemap", basemapEnabled ? "on" : "off")
      } catch (error) {
        // The setting still applies to this tab.
      }
    })
    $("#id-tab-btn-hidden-zones").on("click", function(event) {
      event.stopPropagation()
      var enabled = this.getAttribute("aria-pressed") !== "true"
      this.setAttribute("aria-pressed", enabled)
      mMAP.showHiddenZones(enabled)
    })

    $("#id-center-device").on("click", centerOnDevice)
    L.control.custombutton({
      title: "Center on player",
      icon: "fa fa-circle-o fa-lg",
      callback: function() {
        locationRequest++
        map.closePopup().setView(player.getLatLng(), 16, { animate: false })
      }
    }).addTo(map)

    L.control.custombutton({
      title: "Fit zones on map",
      icon: "fa fa-square-o fa-lg",
      callback: function() {
        locationRequest++
        var bounds = L.latLngBounds([])
        zones.forEach(function(zone) {
          if (zone && map.hasLayer(zone) && zone.getBounds().isValid())
            bounds.extend(zone.getBounds())
        })
        if (!bounds.isValid()) {
          L.popup().setLatLng(map.getCenter()).setContent("No zones are shown on the map yet.").openOn(map)
          return
        }
        var padding = L.point(24, 24)
        var panel = document.querySelector(".emulator-dialog")
        if (panel && panel.offsetWidth) {
          var frame = map.getContainer().getBoundingClientRect()
          var rect = panel.getBoundingClientRect()
          if (rect.width >= frame.width - 4)
            padding.y += Math.min(frame.height / 2, Math.max(0, frame.bottom - rect.top))
          else if (rect.right >= frame.right - 24)
            padding.x += Math.min(frame.width / 2, rect.width)
        }
        map.closePopup().fitBounds(bounds, { paddingTopLeft: [48, 48], paddingBottomRight: padding, maxZoom: 17, animate: false })
      }
    }).addTo(map)

    L.control.scale({
      position: "bottomleft",
      maxWidth: 200
    }).addTo(map)

    // player
    player = L.marker(loc, {
      title       : "Player",
      draggable   : true,
      zIndexOffset: 1000,
      icon        : L.AwesomeMarkers.icon({
        icon       : "user" ,
        prefix     : "fa"   ,
        markerColor: "green"
      })
    })
    player.on("dragend", _mapOnPlayerMoveEnd)
    player.on("drag"   , _.throttle(_mapOnPlayerMove, 500))
    player.addTo(map)
    mGPS.on("evt-device-status", function(active) {
      if (active) player.dragging.disable()
      else player.dragging.enable()
    })
  }

  var ViewEMap = Backbone.View.extend({
    initialize: function() {
      var origin = { lat: 0, lng: 0 }

      _mapCreate($("#id-emap")[0], origin)

      mMAP.Create()
      mMAP.setPlayerLocation(origin)

      // fullpage plugin event: redraw map when section1 (= map) is loaded
      this.listenTo(App, "evt-app-on-section-loaded", function(anchor, index) {
        if (index == 1)
          map.invalidateSize()
      })

      // fullpage plugin event: redraw map when window is resized
      this.listenTo(App, "evt-app-on-window-resize", function() {
        map.invalidateSize()
      })

      this.listenTo(mMAP, "evt-map-set-player-location", function(loc) {
        player.setLatLng(loc)
      })

      // mMAP.Setup(location) event
      this.listenTo(mMAP, "evt-map-start", function(loc) {
        locationRequest++
        map.setView(loc, 16, { animate: false })
      })

      // mMAP.Reset() event
      this.listenTo(mMAP, "evt-map-reset", function() {
        for(var i = 0 ; i < zones.length ; i++) {
          var zone = zones[i]
          if (zone && map.hasLayer(zone))
            map.removeLayer(zone)
          zones[i] = null
        }
      })

      // mMAP.RefreshZone(zone) event (insert a zone)
      this.listenTo(mMAP, "evt-map-insert-zone", function(zone) {
        var id = zone.idx

        if (zones[id] == null)
          zones[id] = L.polygon([], { weight: 3 })

        if (zone.visible)
          zones[id].setStyle({ color: "green" })
        else
          zones[id].setStyle({ color: "red" })

        zones[id].setLatLngs(zone.points)
        var label = document.createElement("span")
        label.textContent = zone.name+" ("+(zone.visible ? "visible" : "not visible")+")"
        zones[id].bindPopup(label)

        if (! map.hasLayer(zones[id]))
          zones[id].addTo(map)
        zones[id].redraw()
      })

      // mMAP.RefreshZone(zone) event (remove a zone)
      this.listenTo(mMAP, "evt-map-remove-zone", function(zone) {
        var id = zone.idx
        if (zones[id] && map.hasLayer(zones[id]))
          map.removeLayer(zones[id])
      })
    },
  })

  // singleton
  var _instance;
  return function getViewEMap() {
    return (_instance = (_instance || new ViewEMap()))
  }
});
