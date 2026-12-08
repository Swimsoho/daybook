// Reads a user's EXISTING calendar into Daybook (read-only), with zero admin setup and no OAuth.
// The user pastes their calendar's private "secret iCal address" (Google/Outlook/Apple all expose
// one per person); this fetches that .ics feed server-side (browsers can't — the feeds send no CORS
// headers) and returns the events in a window, with recurring events expanded. The client shows them
// read-only on the Calendar/Today views. It can never change the user's calendar — iCal is read-only.
//
// Called via supabase.functions.invoke('calendar-import', { body: { url } }). verify_jwt stays on.

import ICAL from 'npm:ical.js@2'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

const DAY = 86400000
const MAX_EVENTS = 800

type Ev = { id: string; title: string; start: string; end: string; allDay: boolean; location?: string }

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  let url = String(body.url ?? '').trim()
  if (!url) return json({ error: 'Paste your calendar’s secret iCal (ICS) link.' })
  // Many providers give a webcal:// link — same thing over https.
  if (url.startsWith('webcal://')) url = 'https://' + url.slice('webcal://'.length)
  if (!/^https?:\/\//i.test(url)) return json({ error: 'That doesn’t look like a calendar link — it should start with https:// (or webcal://).' })

  let text: string
  try {
    const resp = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(12000), headers: { 'User-Agent': 'Daybook calendar-import' } })
    if (!resp.ok) return json({ error: `Couldn’t fetch that calendar (HTTP ${resp.status}). Check the link is the private iCal/ICS address and still valid.` })
    text = await resp.text()
  } catch (e) {
    return json({ error: `Couldn’t reach that calendar link: ${String((e as Error).message ?? e)}` })
  }
  if (!/BEGIN:VCALENDAR/i.test(text)) return json({ error: 'That link didn’t return a calendar (ICS) feed — make sure you copied the iCal/ICS address, not the normal web page link.' })

  const now = Date.now()
  const windowStart = now - 35 * DAY
  const windowEnd = now + 120 * DAY

  const events: Ev[] = []
  try {
    const comp = new ICAL.Component(ICAL.parse(text))
    const vevents = comp.getAllSubcomponents('vevent')
    for (const ve of vevents) {
      if (events.length >= MAX_EVENTS) break
      let event: any
      try { event = new ICAL.Event(ve) } catch { continue }
      const summary = String(event.summary ?? '(no title)').slice(0, 300)
      const location = event.location ? String(event.location).slice(0, 300) : undefined
      const uid = String(event.uid ?? Math.random().toString(36).slice(2))
      const allDay = !!event.startDate?.isDate

      const pushOcc = (startJs: Date, endJs: Date, suffix = '') => {
        events.push({
          id: `${uid}${suffix}`,
          title: summary,
          start: startJs.toISOString(),
          end: endJs.toISOString(),
          allDay,
          ...(location ? { location } : {}),
        })
      }

      if (event.isRecurring()) {
        // Expand occurrences within the window (bounded, so an endless RRULE can't run away).
        const it = event.iterator()
        let next: any
        let guard = 0
        while ((next = it.next()) && guard++ < 1200 && events.length < MAX_EVENTS) {
          const startMs = next.toJSDate().getTime()
          if (startMs > windowEnd) break
          if (startMs < windowStart) continue
          const det = event.getOccurrenceDetails(next)
          pushOcc(det.startDate.toJSDate(), det.endDate.toJSDate(), `@${startMs}`)
        }
      } else {
        const startJs = event.startDate?.toJSDate()
        const endJs = event.endDate?.toJSDate() ?? startJs
        if (!startJs) continue
        const startMs = startJs.getTime()
        if (startMs >= windowStart && startMs <= windowEnd) pushOcc(startJs, endJs)
      }
    }
  } catch (e) {
    return json({ error: `Couldn’t read that calendar feed: ${String((e as Error).message ?? e)}` })
  }

  events.sort((a, b) => a.start.localeCompare(b.start))
  return json({ ok: true, events, count: events.length })
})
