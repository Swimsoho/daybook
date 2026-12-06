// Public calendar feed (ICS) so Daybook tasks show up in Google / Outlook / Apple Calendar and stay
// in sync — the user subscribes to this URL once in their calendar app, and it re-fetches on its own
// schedule (every few hours). One-way: Daybook → their calendar.
//
// Deployed PUBLIC (verify_jwt: false via supabase/config.toml) because a calendar app can't send a
// Supabase JWT — same model as shared-project/shared-task. It's guarded instead by a long random
// token in the URL (?token=…), which the user creates in Settings → Calendar sync and can rotate or
// turn off at any time. The token is stored on that account's settings.calendarFeedToken.
//
// URL: https://<project-ref>.supabase.co/functions/v1/calendar-feed?token=<token>

import { createClient } from 'npm:@supabase/supabase-js@2'

function ics(lines: string[]) {
  return new Response(lines.join('\r\n'), {
    status: 200,
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'no-cache', 'Access-Control-Allow-Origin': '*' },
  })
}
// Escape a value for an ICS TEXT field (commas, semicolons, backslashes, newlines).
function esc(s: string) {
  return String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}
const ymd = (d: string) => d.replace(/-/g, '') // 2026-12-10 -> 20261210
function addDayYmd(d: string): string {
  const dt = new Date(d + 'T00:00:00Z'); dt.setUTCDate(dt.getUTCDate() + 1)
  return dt.toISOString().slice(0, 10).replace(/-/g, '')
}
const nowStamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')

type Task = { id: string; title: string; status: string; due?: string; startTime?: string; notes?: string; type?: string }

Deno.serve(async (req) => {
  const token = new URL(req.url).searchParams.get('token')?.trim() ?? ''
  if (token.length < 12) return new Response('Missing or invalid token', { status: 400 })

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: rows } = await admin
    .from('workspace_state')
    .select('data')
    .eq('data->settings->>calendarFeedToken', token)
    .limit(1)
  const row = rows?.[0]
  if (!row) return new Response('Calendar not found — the link may have been turned off or rotated.', { status: 404 })

  const state = (row.data ?? {}) as { tasks?: Task[] }
  const tasks = Array.isArray(state.tasks) ? state.tasks : []
  const out: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Daybook//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'X-WR-CALNAME:Daybook',
    'NAME:Daybook',
    'REFRESH-INTERVAL;VALUE=DURATION:PT4H',
    'X-PUBLISHED-TTL:PT4H',
  ]
  const stamp = nowStamp()
  for (const t of tasks) {
    const due = String(t.due ?? '')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(due)) continue
    if (t.status === 'done' || t.status === 'dropped') continue
    const timed = /^\d{2}:\d{2}$/.test(String(t.startTime ?? ''))
    out.push('BEGIN:VEVENT')
    out.push(`UID:${esc(t.id)}@daybook`)
    out.push(`DTSTAMP:${stamp}`)
    if (timed) {
      // Floating local time (no TZID/Z) so it shows at that clock time in the viewer's calendar.
      const hhmm = String(t.startTime).replace(':', '')
      out.push(`DTSTART:${ymd(due)}T${hhmm}00`)
      out.push(`DURATION:PT30M`)
    } else {
      out.push(`DTSTART;VALUE=DATE:${ymd(due)}`)
      out.push(`DTEND;VALUE=DATE:${addDayYmd(due)}`)
    }
    const prefix = t.type === 'call' ? '📞 ' : t.type === 'meeting' ? '👥 ' : ''
    out.push(`SUMMARY:${esc(prefix + (t.title || 'Untitled'))}`)
    if (t.notes) out.push(`DESCRIPTION:${esc(t.notes)}`)
    out.push('END:VEVENT')
  }
  out.push('END:VCALENDAR')
  return ics(out)
})
