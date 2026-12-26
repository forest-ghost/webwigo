// Both players POST here on their own origin. Only the account's D1 dashboard
// has read access. No attachments, query strings, request headers or logs.
const sites = new Map([
  ["wherigo-explorer.pages.dev", "Explorer"],
  ["sandbox.wherigo-explorer.pages.dev", "Explorer"],
  ["webwigo.pages.dev", "WebWigo"],
  ["sandbox.webwigo.pages.dev", "WebWigo"]
])
const reply = (status, body = {}) => Response.json(body, {
  status, headers:{"Cache-Control":"no-store", "X-Content-Type-Options":"nosniff"}
})

async function readReport(request) {
  // The length header may be missing on a streamed request.
  const reader = request.body.getReader()
  const decoder = new TextDecoder("utf-8", {fatal:true})
  let bytes = 0, text = ""
  while (true) {
    const {value, done} = await reader.read()
    if (done) break
    if ((bytes += value.byteLength) > 8192) {
      await reader.cancel()
      return null
    }
    text += decoder.decode(value, {stream:true})
  }
  return JSON.parse(text + decoder.decode())
}

export async function onRequest({request, env}) {
  if (request.method !== "POST") return reply(405)
  const url = new URL(request.url)
  const player = sites.get(url.hostname)
  if (!player || url.protocol !== "https:" || request.headers.get("Origin") !== url.origin ||
      url.search || url.pathname !== "/api/problem-report") return reply(403)
  if (request.headers.get("Content-Type")?.split(";")[0].trim() !== "application/json") return reply(415)
  if (Number(request.headers.get("Content-Length")) > 8192) return reply(413)
  let report
  try { report = await readReport(request) } catch { return reply(400) }
  if (!report) return reply(400)
  const {id, note, cartridge, details} = report
  const plain = (s, limit) => typeof s === "string" && s.length <= limit && !/[\x00-\x08\x0b-\x1f\x7f]/.test(s)
  if (Object.keys(report).length !== 4 || typeof id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(id) ||
      !plain(note,400) || !plain(cartridge,140) || !plain(details,1600) ||
      !details.startsWith(player + " ") || !details.includes("\nScreen: ")) return reply(400)

  if (!env.REPORTS) return reply(503)
  try {
    // One atomic write with a per-player hourly cap. No IP or cookie tracking.
    const result = await env.REPORTS.prepare(
      "INSERT INTO reports (id,player,note,cartridge,details) SELECT ?,?,?,?,? " +
      "WHERE (SELECT COUNT(*) FROM reports WHERE player=? AND received_at>=datetime('now','-1 hour'))<120 " +
      "ON CONFLICT(id) DO NOTHING"
    ).bind(id,player,note,cartridge,details,player).run()
    if (!result.success) return reply(503)
    if (result.meta.changes === 1) return reply(201,{received:id})
    // If a response was lost, confirm a retry only for the same exact report.
    const prior = await env.REPORTS.prepare(
      "SELECT 1 FROM reports WHERE id=? AND player=? AND note=? AND cartridge=? AND details=?"
    ).bind(id,player,note,cartridge,details).first()
    return prior ? reply(200,{received:id}) : reply(429)
  } catch {
    return reply(503)
  }
}
