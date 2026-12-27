# WebWigo

WebWigo is an online emulator for testing Wherigo cartridges in your browser.
Load a cartridge, walk the player around a map with simulated GPS, and watch
how your zones, messages, inputs and timers behave, with no device and no
install.

**kikinoot** created the [original WebWigo](https://webwigo.net/).
Forest-Ghost redesigned and maintains this independent version based on
the [original source code](https://github.com/nbertin/webwigo).

**Try it: [webwigo.pages.dev](https://webwigo.pages.dev)**

WebWigo is made for cartridge builders. It is a testing tool, not a field
player: it does not use your real GPS and does not work offline.

## Features

- Plays .gwc, .gwz and .lua cartridges, loaded from your computer or a
  `cart_url` link. GWZ archives can include extra Lua modules.
- Simulated GPS: drag the player on the map to move. Zones show as pins, and
  hidden zones can be shown from **Settings**.
- Works on phones, tablets and desktops. On a phone the map fills the screen
  and the game sits in a sheet below it; a vertical layout is in **Settings**.
- Emulator skins (Default, Phone, GPS and Cartographer), dark mode, and metric
  or imperial distances.
- Builder tools in the **Tools** menu: a **Debug panel** with the Lua log
  and errors, the cartridge **Code** view, **Reload file** to reread a
  cartridge after an edit, and **Stop cartridge** to reset the run while
  keeping the cartridge loaded.
- The **Starting point** button shows the distance back to where you started.
  **Center map on start** moves only the view. **Move player to start**
  moves the simulated GPS pin without restarting. Normal zone events still apply.
  The crosshairs center the player in the visible part of the map.
- In the desktop debug panel, use ↑ and ↓ or the history buttons to recall
  Lua commands. Press Enter to run the displayed command. Down past the newest
  entry restores your draft. The last 60 commands stay in memory until you
  load a cartridge or refresh the page.
- Cartridge sounds and Garmin FDL tones play in the browser.
- **Classic WebWigo**, the original interface, is still linked from the
  **Settings** menu.

## Using WebWigo

Open the site, choose a cartridge file or drop one anywhere on the page, then
press **Play**. Wherigo Engine starts in a dedicated worker on Play.
**Simulated GPS** is on by default and sends your position to the cartridge
when you drag the player marker.

Supported cartridge audio plays from the loaded file. Use the sound button to
mute or unmute it. If the browser blocks automatic playback, the same button
starts the sound.

When a GWZ archive holds several Lua files, WebWigo prefers a root
`cartridge.lua` or `_cartridge.lua`. For a loose Lua source file that uses
other Lua files, load the complete GWZ archive.

OpenStreetMap tiles need internet access. Turn off **Basemap** in **Settings**
before loading a cartridge if you want to test with a blank map and no tile
requests. Refreshing the browser clears the play session.

## Run locally

Clone the repository and start an HTTP server from the checkout:

```sh
git clone https://github.com/forest-ghost/webwigo.git
cd webwigo
python3 tools/serve.py 8000
```

On Windows, use `py -3` in place of `python3` if you use the Python launcher.
Open [http://127.0.0.1:8000/](http://127.0.0.1:8000/) in your browser.

## Video clues and inventory instruments

Cartridges can mark a PNG with a version 1 `wrVP` chunk immediately after
`IHDR`. A linked video in a message opens in a separate tab only when
selected. The original message buttons still control the game. No video
or preview is fetched by the player.

In Inventory, the distance meter, hot and cold dial and compass (four
directions, eight directions or degrees) show the cartridge's own readings.
Selecting an instrument activates its enabled **Check position** command.
Regular images, embedded clips and unsupported markers keep their still
image and text fallback.

Automatic error reports are on by default on the main site and sandbox. The welcome screen shows the current setting. Use **Settings > Automatic error reports** to turn them off and clear pending reports on this site. Automatic reports exclude cartridge files, player names, answers, notes and coordinates.

Use **Tools > Report a problem** (**Menu** on phones) to review the details.
**Send report** submits the report to the private support inbox. Keep personal
information, source code and answers out of notes. You can also copy the report.
[How reports work](docs/player-pair.md#private-problem-reports)

## Embedding a local copy

Serve the complete packaged directory alongside a trusted application on
the same origin. Keep the frame and worker response policies in `_headers`
and adjust their paths for the mount point. Use a plain iframe URL without a
query string and set `referrerpolicy="no-referrer"`. A same-origin frame
shares the application's trust boundary and browser storage.

The iframe setting keeps the parent URL out of the navigation request.
Serve the player with `Referrer-Policy: strict-origin`. With Basemap on,
the browser sends the site origin and requests tiles for the visible area
under the [OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/).
Turn Basemap off to stop tile requests.

After the iframe loads, connect once per document. Handle missing APIs,
timeouts and rejected promises in the enclosing application.

```js
const api = frame.contentWindow.WebWigo
if (api?.apiVersion !== 1) throw Error("Unsupported player")
const player = await api.connect({
  title: "Field notes", color: "#174675",
  controls: { restart: true },
  labels: { exit: "Close" },
  onExit() { frame.remove() }
})
await player.load(file, true)
```

- `api.assets` is the packaged asset ID. `connect()` waits for startup.
  Omit it for the regular player. The API is only installed in frames.
- `title` is plain text. Use short button labels and a six-digit hex
  background color with sufficient contrast for white text.
- `controls` accepts booleans. The defaults enable `files`, `reload`,
  `playStop`, `tools`, `settings`, `classic` and `fieldMedia`. Hosts that
  supply their own video and instrument UI can set `fieldMedia: false`
  to keep the original PNGs. Set `restart` to enable
  a separate restart button. Disabling files also hides reload and
  blocks drops. Embedded menus ignore the saved shortcut bar preference.
- Set `onExit` for a persistent navigation button or `onAction` for an
  extra action. The host handles both callbacks and decides when to
  remove the frame. Available `labels` are `exit`, `action`, `restart`,
  `load`, `tools` and `settings`. Compact layouts group secondary actions
  under Menu.
- `load(file, autoplay = false)` accepts a local GWC, GWZ or Lua File.
  It resolves after reading the file and optionally requesting Play.
  Read failures reject. Runtime failures use the player's usual retry UI.
  `restart()` starts the loaded cartridge again from the beginning.
  Confirm any loss of progress before calling either method directly.
  The interactive Restart button asks before discarding a running game.
- A host with file controls disabled can pass a third argument to `load`,
  e.g. `{testTarget: {lat: 48.1, lng: 11.5, radius: 15, label: "Test target"}}`.
  The host supplies its own coordinates and radius in meters. This dashed
  map reference has no effect on the cartridge, zone events or inventory.
  It survives restart and is cleared on the next load. The player never
  derives the reference from a file or a hidden zone.
  For a compiled test, pass `labels.testTarget` to `connect` to display
  a Settings switch in the disabled hidden-zones slot while the reference
  is present. The reference starts visible on each load. Hiding it also
  excludes it from Fit zones. The switch never changes game visibility.

On supported touch devices, open a compass instrument and tap **Use phone compass** to orient the dial. Hold the device flat. If access is denied or there is no absolute heading, the dial stays north up. The cartridge supplies the displayed bearing. Closing the instrument stops the sensor.

## How it is built

The app runs in the browser without a build step. The page starts at
`index.html`. Browser code is in `js/`, bundled libraries are in `lib/`, and
`js/lib/m_engine.js` connects the player to the worker in `engine/js/`.
Load previews the selected file. Play sends its original bytes to the worker.
Only locally chosen Lua and GWZ files opt in to builder diagnostics in a
development build. The UI uses Backbone, Leaflet 1.9.4, RequireJS 2.3.8, and JSZip 3.10.2.

## Hosting

The site is hosted on Cloudflare Pages, which builds the static player from
this repository on every push. The production site is https://webwigo.pages.dev, built from master, and every
other branch gets a preview such as https://sandbox.webwigo.pages.dev. The
build runs `node tools/package-site.cjs` and publishes the player assets and
licenses from the dist directory. Packaging combines application styles in document order and collects the startup modules and templates into the second loading stage. Use literal arrays of double-quoted dependencies in those modules. The loose source site still works without a build.
The **Classic WebWigo** link opens a separate page built from pinned commit
c2bc7eb. The matching GitHub source archive is cached in tools/classic/ so
clean builds can package Classic without downloading it again.

## Cloudflare preview

Run the package script from the checkout to prepare the static site in a
temporary directory. The script prints the path to pass to Cloudflare's cf CLI.

    node tools/package-site.cjs
    cf deploy <printed-directory> --dry-run

After signing in to the intended Cloudflare account, use the same deploy
command without the dry-run flag. The configuration names the Worker
webwigo-preview. The package contains the player files and licenses. Test
fixtures, local cartridges, draft documents, and environment files stay out
of the upload.

## Regression tests

Run these commands from the checkout with Node.js 20 or later, npm, and Python 3:

```sh
npm --prefix tests ci
npm --prefix tests run install-browsers
npm --prefix tests run preflight
```

Before pushing a release, run preflight on the exact commit to be pushed. It checks the packaged startup in Chromium and WebKit, then runs the player suite against the source site in Chromium and Firefox.
The fixtures use fictional data. The tests generate the cartridge archives
and audio in memory and block external requests, including map tiles.
To rebuild the compiled fixtures, use both a 32-bit and a 64-bit Lua 5.1 compiler:

```sh
luac -s -o tests/fixtures/media.luac tests/fixtures/media.lua
luac64 -s -o tests/fixtures/media-64.luac tests/fixtures/media.lua
```

## License and trademark

WebWigo is released under the [GNU General Public License v3](LICENSE).
Wherigo is a trademark of Groundspeak Inc.
