import React, { useEffect, useMemo, useState } from 'react'
import { ChevronLeft, ChevronRight, Cake, Heart, CalendarClock, CalendarDays } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Task, fmtDate, today } from '@/lib/model'
import { isOverdue, openTasks, useStore } from '@/lib/store'
import { useCloud, type ExternalEvent } from '@/lib/cloud'
import { TaskDetail, TaskDialog, QuickAdd } from '@/components/tasks'
import { EmptyNote, PriorityChip } from '@/components/bits'
import { ExportMenu } from '@/components/ExportMenu'

// The in-app calendar (Phase 1). Shows your own Daybook data — open tasks on their due date and
// every "Dates to Remember" entry (birthdays/anniversaries repeat each year) — in a month grid or
// an agenda list, and lets you drop a new task straight onto a day. External calendar sync
// (Google / Microsoft 365 / Yahoo / iCloud) is a separate, later phase.

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

const pad = (n: number) => String(n).padStart(2, '0')
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const mmdd = (iso: string) => iso.slice(5) // "MM-DD"

interface DateItem { id: string; name: string; type: string; recurring: boolean }

const DATE_ICON: Record<string, React.ReactNode> = {
  Birthday: <Cake className="h-3 w-3 text-[hsl(330_50%_52%)]" />,
  Anniversary: <Heart className="h-3 w-3 text-[hsl(0_60%_52%)]" />,
  Other: <CalendarClock className="h-3 w-3 text-muted-foreground" />,
}

export default function CalendarPage() {
  const { state } = useStore()
  const now = new Date()
  const [view, setView] = useState<'month' | 'day' | 'agenda'>('month')
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() }) // month being viewed
  const [selected, setSelected] = useState<string>(today())
  const [openTask, setOpenTask] = useState<Task | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)

  // Imported external-calendar events (read-only), fetched live from the user's iCal link via the
  // calendar-import function. Only the link is stored (in settings); events are always fresh.
  const cloud = useCloud()
  const importUrl = state.settings.calendarImportUrl
  const [extEvents, setExtEvents] = useState<ExternalEvent[]>([])
  useEffect(() => {
    if (!cloud || !importUrl) { setExtEvents([]); return }
    let cancelled = false
    void cloud.importCalendar(importUrl).then(r => { if (!cancelled && r.events) setExtEvents(r.events) })
    return () => { cancelled = true }
  }, [cloud, importUrl])

  const areaColor = (areaId?: string) => state.areas.find(a => a.id === areaId)?.color ?? 'hsl(215 15% 60%)'

  // Open tasks that have a due date, indexed by that date.
  const tasksByDate = useMemo(() => {
    const map = new Map<string, Task[]>()
    for (const t of openTasks(state)) {
      if (!t.due) continue
      const arr = map.get(t.due) ?? []
      arr.push(t)
      map.set(t.due, arr)
    }
    return map
  }, [state])

  // Dates-to-Remember entries. Non-recurring are keyed by full date; recurring by MM-DD so they
  // show in whatever year you're looking at.
  const datesTracker = state.trackers.find(t => t.id === 'trk_dates' && t.active)
  const { datesByFull, datesByMonthDay } = useMemo(() => {
    const byFull = new Map<string, DateItem[]>()
    const byMD = new Map<string, DateItem[]>()
    if (datesTracker) {
      for (const e of state.entries) {
        if (e.trackerId !== datesTracker.id) continue
        const date = String(e.values.date ?? '')
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue
        const item: DateItem = {
          id: e.id, name: String(e.values.name ?? 'Untitled'),
          type: String(e.values.type ?? 'Other'), recurring: !!e.values.recurring,
        }
        if (item.recurring) {
          const k = mmdd(date); const arr = byMD.get(k) ?? []; arr.push(item); byMD.set(k, arr)
        } else {
          const arr = byFull.get(date) ?? []; arr.push(item); byFull.set(date, arr)
        }
      }
    }
    return { datesByFull: byFull, datesByMonthDay: byMD }
  }, [state.entries, datesTracker])

  const datesOn = (iso: string): DateItem[] => [...(datesByFull.get(iso) ?? []), ...(datesByMonthDay.get(mmdd(iso)) ?? [])]
  const tasksOn = (iso: string): Task[] => tasksByDate.get(iso) ?? []

  // Imported events indexed by their local start date.
  const eventsByDate = useMemo(() => {
    const map = new Map<string, ExternalEvent[]>()
    for (const ev of extEvents) {
      const k = ymd(new Date(ev.start))
      const arr = map.get(k) ?? []; arr.push(ev); map.set(k, arr)
    }
    return map
  }, [extEvents])
  const eventsOn = (iso: string): ExternalEvent[] => eventsByDate.get(iso) ?? []
  const evTime = (ev: ExternalEvent) => ev.allDay ? 'all day' : new Date(ev.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

  // ---- Month grid: 6 weeks starting on the Sunday on/before the 1st ----
  const gridCells = useMemo(() => {
    const first = new Date(cursor.y, cursor.m, 1)
    const start = new Date(cursor.y, cursor.m, 1 - first.getDay())
    return Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i))
  }, [cursor])
  // Drop a trailing all-next-month week if unused, so short months don't show an empty 6th row.
  const weeks = useMemo(() => {
    const rows: Date[][] = []
    for (let i = 0; i < gridCells.length; i += 7) rows.push(gridCells.slice(i, i + 7))
    while (rows.length > 4 && rows[rows.length - 1].every(d => d.getMonth() !== cursor.m)) rows.pop()
    return rows
  }, [gridCells, cursor.m])

  const goMonth = (delta: number) => {
    const d = new Date(cursor.y, cursor.m + delta, 1)
    setCursor({ y: d.getFullYear(), m: d.getMonth() })
  }
  const goToday = () => { setCursor({ y: now.getFullYear(), m: now.getMonth() }); setSelected(today()) }

  const todayIso = today()
  const selItems = { tasks: tasksOn(selected), dates: datesOn(selected), events: eventsOn(selected) }

  // ---- Day timeline: lay the selected day's timed tasks out as blocks by start time ----
  const shiftDay = (delta: number) => { const d = new Date(selected + 'T12:00:00'); d.setDate(d.getDate() + delta); setSelected(ymd(d)) }
  const PX_PER_MIN = 0.9
  const isTime = (s?: string) => /^\d{2}:\d{2}$/.test(s ?? '')
  const minutesOf = (hhmm: string) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + (m || 0) }
  const dayLayout = useMemo(() => {
    const all = tasksOn(selected)
    const timed = all.filter(t => isTime(t.startTime)).sort((a, b) => minutesOf(a.startTime!) - minutesOf(b.startTime!))
    const unscheduled = all.filter(t => !isTime(t.startTime))
    let startH = 7, endH = 20
    for (const t of timed) {
      const s = minutesOf(t.startTime!); const e = s + Math.max(t.estMinutes ?? 30, 15)
      startH = Math.min(startH, Math.floor(s / 60)); endH = Math.max(endH, Math.ceil(e / 60))
    }
    startH = Math.max(0, startH); endH = Math.min(24, Math.max(endH, startH + 1))
    const laneEnds: number[] = []
    const placed = timed.map(t => {
      const s = minutesOf(t.startTime!); const dur = Math.max(t.estMinutes ?? 30, 15); const e = s + dur
      let lane = laneEnds.findIndex(end => s >= end)
      if (lane === -1) { lane = laneEnds.length; laneEnds.push(e) } else laneEnds[lane] = e
      return { t, s, e, lane }
    })
    const hours = Array.from({ length: endH - startH + 1 }, (_, i) => startH + i)
    return { placed, unscheduled, dates: datesOn(selected), startH, endH, hours, laneCount: Math.max(1, laneEnds.length) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, tasksByDate, datesByFull, datesByMonthDay])
  const nowMin = now.getHours() * 60 + now.getMinutes()

  // ---- Agenda: next 60 days, only days that have something ----
  const agenda = useMemo(() => {
    const out: { iso: string; tasks: Task[]; dates: DateItem[]; events: ExternalEvent[] }[] = []
    const base = new Date()
    for (let i = 0; i < 60; i++) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i)
      const iso = ymd(d)
      const tasks = tasksOn(iso), dates = datesOn(iso), events = eventsOn(iso)
      if (tasks.length || dates.length || events.length) out.push({ iso, tasks, dates, events })
    }
    return out
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tasksByDate, datesByFull, datesByMonthDay, eventsByDate])

  return (
    <div className="grid grid-cols-1 gap-4">
      {/* Controls */}
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          <button onClick={() => goMonth(-1)} className="h-8 w-8 grid place-items-center border border-border rounded-sm hover:bg-accent"><ChevronLeft className="h-4 w-4" /></button>
          <button onClick={() => goMonth(1)} className="h-8 w-8 grid place-items-center border border-border rounded-sm hover:bg-accent"><ChevronRight className="h-4 w-4" /></button>
          <button onClick={goToday} className="h-8 px-2.5 text-[12px] border border-border rounded-sm hover:bg-accent">Today</button>
        </div>
        <h2 className="font-display text-[18px] font-semibold tracking-tight ml-1">{MONTHS[cursor.m]} {cursor.y}</h2>
        <ExportMenu className="h-8 ml-auto" label="Export agenda" getData={() => ({
          title: 'Calendar — next 60 days',
          subtitle: 'Dated tasks and Dates to Remember',
          headers: ['Date', 'Type', 'Title', 'Area / detail', 'Priority'],
          rows: agenda.flatMap(day => [
            ...day.dates.map(d => [fmtDate(day.iso), d.type + (d.recurring ? ' (yearly)' : ''), d.name, 'Date to remember', '']),
            ...day.tasks.map(t => [fmtDate(day.iso), 'Task', t.title, state.areas.find(a => a.id === t.areaId)?.name ?? '', t.priority]),
          ]),
          filenameBase: 'daybook-calendar',
        })} />
        <div className="flex border border-border rounded-sm overflow-hidden text-[12px]">
          <button onClick={() => setView('month')} className={cn('px-2.5 py-1', view === 'month' ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}>Month</button>
          <button onClick={() => setView('day')} className={cn('px-2.5 py-1 border-l border-border', view === 'day' ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}>Day</button>
          <button onClick={() => setView('agenda')} className={cn('px-2.5 py-1 border-l border-border', view === 'agenda' ? 'bg-primary text-primary-foreground' : 'bg-card hover:bg-accent')}>Agenda</button>
        </div>
      </div>

      {view === 'month' ? (
        <>
          <section className="border border-border bg-card shadow-sm rounded-lg overflow-hidden">
            <div className="grid grid-cols-7 border-b border-border bg-muted/40">
              {WEEKDAYS.map(w => <div key={w} className="px-2 py-1.5 text-[10.5px] uppercase tracking-wide text-muted-foreground font-semibold text-center">{w}</div>)}
            </div>
            <div>
              {weeks.map((week, wi) => (
                <div key={wi} className="grid grid-cols-7 border-b border-border/60 last:border-0">
                  {week.map(d => {
                    const iso = ymd(d)
                    const inMonth = d.getMonth() === cursor.m
                    const isToday = iso === todayIso
                    const isSel = iso === selected
                    const dts = datesOn(iso)
                    const tks = tasksOn(iso)
                    const evs = eventsOn(iso)
                    const items = [
                      ...dts.map(x => ({ kind: 'date' as const, x })),
                      ...evs.map(x => ({ kind: 'event' as const, x })),
                      ...tks.map(x => ({ kind: 'task' as const, x })),
                    ]
                    return (
                      <button
                        key={iso}
                        onClick={() => setSelected(iso)}
                        className={cn(
                          'min-h-[92px] border-r border-border/60 last:border-r-0 p-1 text-left align-top flex flex-col gap-0.5 transition-colors',
                          !inMonth && 'bg-muted/20 text-muted-foreground',
                          isSel && 'ring-2 ring-inset ring-primary/60',
                          'hover:bg-accent/40',
                        )}
                      >
                        <span className={cn(
                          'text-[11.5px] tabular self-start px-1 rounded-full',
                          isToday && 'bg-primary text-primary-foreground font-semibold',
                        )}>{d.getDate()}</span>
                        <div className="flex flex-col gap-0.5 overflow-hidden">
                          {items.slice(0, 3).map((it, i) => it.kind === 'date' ? (
                            <span key={'d' + it.x.id + i} className="flex items-center gap-1 text-[10.5px] truncate">
                              {DATE_ICON[it.x.type] ?? DATE_ICON.Other}<span className="truncate">{it.x.name}</span>
                            </span>
                          ) : it.kind === 'event' ? (
                            <span key={'e' + it.x.id + i} className="flex items-center gap-1 text-[10.5px] truncate" title={`${evTime(it.x)} · ${it.x.title}`}>
                              <CalendarDays className="h-2.5 w-2.5 shrink-0 text-[hsl(205_65%_48%)]" />
                              <span className="truncate text-[hsl(205_45%_40%)]">{it.x.title}</span>
                            </span>
                          ) : (
                            <span key={'t' + it.x.id + i} className="flex items-center gap-1 text-[10.5px] truncate" title={it.x.title}>
                              <span className="h-2 w-2 rounded-full shrink-0" style={{ background: areaColor(it.x.areaId) }} />
                              <span className={cn('truncate', isOverdue(it.x) && 'text-[hsl(8_60%_45%)]')}>{it.x.title}</span>
                            </span>
                          ))}
                          {items.length > 3 && <span className="text-[10px] text-muted-foreground pl-0.5">+{items.length - 3} more</span>}
                        </div>
                      </button>
                    )
                  })}
                </div>
              ))}
            </div>
          </section>

          {/* Selected-day panel */}
          <section className="border border-border bg-card shadow-sm rounded-lg">
            <div className="px-4 py-2.5 border-b border-border flex items-baseline justify-between">
              <h3 className="font-display text-[15px] font-semibold">{fmtDate(selected)}{selected === todayIso && <span className="text-[11px] text-muted-foreground font-normal"> · today</span>}</h3>
              <span className="text-[11px] text-muted-foreground">{selItems.tasks.length + selItems.dates.length + selItems.events.length} item{selItems.tasks.length + selItems.dates.length + selItems.events.length === 1 ? '' : 's'}</span>
            </div>
            <div className="px-4 py-3 grid grid-cols-1 gap-2">
              {selItems.dates.map(d => (
                <div key={d.id} className="flex items-center gap-2 text-[13px]">
                  {DATE_ICON[d.type] ?? DATE_ICON.Other}<span>{d.name}</span>
                  <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{d.type}{d.recurring ? ' · yearly' : ''}</span>
                </div>
              ))}
              {selItems.events.map(ev => (
                <div key={ev.id} className="flex items-center gap-2 text-[13px]" title={ev.location ? `${ev.title} · ${ev.location}` : ev.title}>
                  <CalendarDays className="h-3 w-3 shrink-0 text-[hsl(205_65%_48%)]" />
                  <span className="text-[11px] text-muted-foreground tabular shrink-0 w-14">{evTime(ev)}</span>
                  <span className="flex-1 truncate text-[hsl(205_45%_38%)]">{ev.title}</span>
                  <span className="text-[9.5px] uppercase tracking-wide text-muted-foreground shrink-0">calendar</span>
                </div>
              ))}
              {selItems.tasks.map(t => (
                <button key={t.id} onClick={() => setOpenTask(t)} className="flex items-center gap-2 text-[13px] text-left hover:text-[hsl(17_63%_47%)]">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ background: areaColor(t.areaId) }} />
                  {t.startTime && <span className="text-[11px] text-muted-foreground tabular shrink-0">{t.startTime}</span>}
                  <span className={cn('flex-1 truncate', isOverdue(t) && 'text-[hsl(8_60%_45%)]')}>{t.title}</span>
                  <PriorityChip p={t.priority} />
                </button>
              ))}
              {selItems.tasks.length === 0 && selItems.dates.length === 0 && selItems.events.length === 0 && (
                <p className="text-[12.5px] text-muted-foreground italic">Nothing on this day yet.</p>
              )}
              {/* Add a task straight onto this day */}
              <div className="border-t border-border/60 pt-2 mt-1">
                <QuickAdd due={selected} placeholder={`Add a task for ${fmtDate(selected)} — type and press Enter`} />
              </div>
            </div>
          </section>
        </>
      ) : view === 'day' ? (
        <section className="border border-border bg-card shadow-sm rounded-lg overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center gap-2">
            <button onClick={() => shiftDay(-1)} className="h-7 w-7 grid place-items-center border border-border rounded-sm hover:bg-accent"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <button onClick={() => shiftDay(1)} className="h-7 w-7 grid place-items-center border border-border rounded-sm hover:bg-accent"><ChevronRight className="h-3.5 w-3.5" /></button>
            <h3 className="font-display text-[15px] font-semibold ml-1">{fmtDate(selected)}{selected === todayIso && <span className="text-[11px] text-muted-foreground font-normal"> · today</span>}</h3>
            <span className="ml-auto text-[11px] text-muted-foreground">{dayLayout.placed.length} timed · {dayLayout.unscheduled.length} untimed</span>
          </div>

          {(dayLayout.dates.length > 0 || dayLayout.unscheduled.length > 0 || eventsOn(selected).length > 0) && (
            <div className="px-4 py-2 border-b border-border/60 flex flex-wrap gap-1.5 items-center">
              {dayLayout.dates.map(d => (
                <span key={d.id} className="inline-flex items-center gap-1 text-[11.5px] border border-border rounded-sm bg-background px-1.5 py-0.5">{DATE_ICON[d.type] ?? DATE_ICON.Other}{d.name}</span>
              ))}
              {eventsOn(selected).map(ev => (
                <span key={ev.id} className="inline-flex items-center gap-1 text-[11.5px] border border-[hsl(205_55%_75%)] rounded-sm bg-[hsl(205_60%_96%)] text-[hsl(205_45%_35%)] px-1.5 py-0.5" title={ev.location ? `${ev.title} · ${ev.location}` : ev.title}>
                  <CalendarDays className="h-2.5 w-2.5" />{ev.allDay ? '' : evTime(ev) + ' '}{ev.title}
                </span>
              ))}
              {dayLayout.unscheduled.length > 0 && <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">No time yet:</span>}
              {dayLayout.unscheduled.map(t => (
                <button key={t.id} onClick={() => setOpenTask(t)} title="Open to set a time" className="inline-flex items-center gap-1 text-[11.5px] border border-dashed border-border rounded-sm bg-background px-1.5 py-0.5 hover:border-input">
                  <span className="h-1.5 w-1.5 rounded-full" style={{ background: areaColor(t.areaId) }} />{t.title}
                </button>
              ))}
            </div>
          )}

          <div className="px-3 py-3 overflow-y-auto" style={{ maxHeight: '64vh' }}>
            <div className="relative" style={{ height: (dayLayout.endH - dayLayout.startH) * 60 * PX_PER_MIN }}>
              {dayLayout.hours.map(h => (
                <div key={h} className="absolute left-0 right-0 border-t border-border/50" style={{ top: (h - dayLayout.startH) * 60 * PX_PER_MIN }}>
                  <span className="absolute -top-2 left-0 text-[10px] text-muted-foreground bg-card pr-1 tabular">{pad(h)}:00</span>
                </div>
              ))}
              {selected === todayIso && nowMin >= dayLayout.startH * 60 && nowMin <= dayLayout.endH * 60 && (
                <div className="absolute left-[40px] right-0 border-t-2 border-[hsl(8_70%_50%)] z-10" style={{ top: (nowMin - dayLayout.startH * 60) * PX_PER_MIN }}>
                  <span className="absolute -top-[5px] -left-[6px] h-2.5 w-2.5 rounded-full bg-[hsl(8_70%_50%)]" />
                </div>
              )}
              {dayLayout.placed.map(({ t, s, e, lane }) => {
                const top = (s - dayLayout.startH * 60) * PX_PER_MIN
                const height = Math.max((e - s) * PX_PER_MIN, 18)
                const w = 100 / dayLayout.laneCount
                return (
                  <button
                    key={t.id}
                    onClick={() => setOpenTask(t)}
                    style={{ top, height, left: `calc(${lane * w}% + 44px)`, width: `calc(${w}% - 48px)`, borderLeft: `3px solid ${areaColor(t.areaId)}` }}
                    className={cn('absolute rounded-sm bg-accent/60 hover:bg-accent px-1.5 py-0.5 text-left overflow-hidden shadow-sm transition-colors', isOverdue(t) && 'ring-1 ring-[hsl(8_60%_50%)]')}
                  >
                    <div className="text-[11px] font-medium truncate leading-tight">{t.startTime} · {t.title}</div>
                    {height > 30 && t.estMinutes ? <div className="text-[10px] text-muted-foreground truncate">{t.estMinutes} min</div> : null}
                  </button>
                )
              })}
              {dayLayout.placed.length === 0 && (
                <div className="absolute inset-x-10 top-6 text-[12.5px] text-muted-foreground italic">No timed tasks for this day. Open any task and set its <b>“At”</b> time (plus an Est. time for length) to block it here.</div>
              )}
            </div>
          </div>

          <div className="px-4 py-2 border-t border-border/60">
            <QuickAdd due={selected} placeholder={`Add a task for ${fmtDate(selected)} — open it to set a time`} />
          </div>
        </section>
      ) : (
        <section className="border border-border bg-card shadow-sm rounded-lg">
          <div className="px-4 py-2.5 border-b border-border">
            <h3 className="font-display text-[15px] font-semibold">Next 60 days</h3>
          </div>
          {agenda.length === 0 && <EmptyNote>Nothing scheduled in the next 60 days.</EmptyNote>}
          {agenda.map(day => (
            <div key={day.iso} className="px-4 py-2 border-b border-border/60 last:border-0 grid grid-cols-1 gap-1">
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground">{fmtDate(day.iso)}{day.iso === todayIso && ' · today'}</div>
              {day.dates.map(d => (
                <div key={d.id} className="flex items-center gap-2 text-[13px] pl-1">
                  {DATE_ICON[d.type] ?? DATE_ICON.Other}<span>{d.name}</span>
                  <span className="text-[10.5px] uppercase tracking-wide text-muted-foreground">{d.type}</span>
                </div>
              ))}
              {day.events.map(ev => (
                <div key={ev.id} className="flex items-center gap-2 text-[13px] pl-1" title={ev.location ? `${ev.title} · ${ev.location}` : ev.title}>
                  <CalendarDays className="h-3 w-3 shrink-0 text-[hsl(205_65%_48%)]" />
                  <span className="text-[11px] text-muted-foreground tabular shrink-0 w-14">{evTime(ev)}</span>
                  <span className="flex-1 truncate text-[hsl(205_45%_38%)]">{ev.title}</span>
                </div>
              ))}
              {day.tasks.map(t => (
                <button key={t.id} onClick={() => setOpenTask(t)} className="flex items-center gap-2 text-[13px] pl-1 text-left hover:text-[hsl(17_63%_47%)]">
                  <span className="h-2 w-2 rounded-full shrink-0" style={{ background: areaColor(t.areaId) }} />
                  {t.startTime && <span className="text-[11px] text-muted-foreground tabular shrink-0">{t.startTime}</span>}
                  <span className={cn('flex-1 truncate', isOverdue(t) && 'text-[hsl(8_60%_45%)]')}>{t.title}</span>
                  <PriorityChip p={t.priority} />
                </button>
              ))}
            </div>
          ))}
        </section>
      )}

      <p className="text-[11px] text-muted-foreground">
        Showing your Daybook tasks (by due date), Dates to Remember{importUrl ? ', and your connected calendar’s events (in blue)' : ''}. {importUrl ? 'Calendar events are read-only.' : <>To see your Google / Outlook / Apple calendar events here, connect it under <b>Settings → Bring your calendar into Daybook</b>.</>} You can also push your Daybook tasks out to your calendar with <b>Settings → Show your tasks in your calendar</b>.
      </p>

      <TaskDetail task={openTask} onClose={() => setOpenTask(null)} onEdit={t => setEditTask(t)} />
      <TaskDialog open={!!editTask} onClose={() => setEditTask(null)} task={editTask} />
    </div>
  )
}
