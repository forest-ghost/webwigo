// Optional field media v1. See lib/field-media.LICENSE.
// Read the original PNG bytes, never an external URL or a decoded canvas.
define([], function() {
  const signature = [137, 80, 78, 71, 13, 10, 26, 10]
  const types = [null, null, null, "link", "reverse", "temperature", "cardinal", "eight", "degrees"]

  function crc32(bytes) {
    let crc = -1
    for (const byte of bytes) {
      crc ^= byte
      for (let bit = 0; bit < 8; bit++)
        crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
    }
    return ~crc >>> 0
  }

  function youtube(url) {
    if (url.port) return false
    let id
    if (url.hostname === "youtu.be")
      id = url.pathname.slice(1)
    else if (["www.youtube.com", "youtube.com", "m.youtube.com", "music.youtube.com"].includes(url.hostname))
      id = url.pathname === "/watch" ? url.searchParams.get("v") :
        url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1]
    return /^[\w-]{11}$/.test(id || "")
  }

  // wrVP must immediately follow IHDR. Unknown attachments (including
  // embedded clips) retain their ordinary still image and written clue.
  return function readField(bytes) {
    if (bytes.length < 63 || bytes.length > 2304 * 1024 || !signature.every((b, i) => bytes[i] === b))
      return
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    if (view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452 || view.getUint32(37) !== 0x77725650)
      return
    const size = view.getUint32(33)
    const end = 41 + size
    if (size < 2 || size > 2050 || end + 16 > bytes.length || bytes[41] !== 1 ||
        crc32(bytes.subarray(37, end)) !== view.getUint32(end)) return
    const type = types[bytes[42]]
    if (!type) return
    if (type !== "link") return size === 2 ? { type } : undefined

    const raw = String.fromCharCode(...bytes.subarray(43, end))
    if (!/^https:\/\/[^/?#]/i.test(raw) || /[^\x21-\x7e]|\\/.test(raw)) return
    try {
      const url = new URL(raw)
      if (url.username || url.password || url.href.length > 2048) return
      return { type, href: url.href, label: youtube(url) ? "Watch on YouTube" : "Open video on " + url.host }
    } catch {
      // A bad attachment must not prevent the cartridge from loading.
    }
  }
})
