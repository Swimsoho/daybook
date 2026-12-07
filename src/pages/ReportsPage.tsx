import React, { useState } from 'react'
import { ChevronRight, Download } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'
import { Task, daysSince, daysBetween, fmtDate, personOverdueBy, resolveTiers, today } from '@/lib/model'
import { isOverdue, openTasks, stalledProjects, useStore } from '@/lib/store'
import { SectionTitle } from '@/components/bits'
import { ExportMenu } from '@/components/ExportMenu'
import { TaskDetail, TaskDialog, TaskRow } from '@/components/tasks'
import { ViewExport } from '@/lib/exportView'

const PRI_COLOR: Record<string, string> = { P0: 'hsl(8 68% 52%)', P1: 'hsl(32 80% 48%)', P2: 'hsl(220 65% 55%)', P3: 'hsl(215 16% 56%)' }

export default function ReportsPage() {
  const { state } = useStore()
  const [tab, setTab] = useState<'standard' | 'exception'>('exception')
  // Drill-through: a KPI card or a breakdown row opens this dialog listing the underlying tasks;
  // each row then opens the real TaskDetail panel, so a number is never a dead end.
  const [drill, setDrill] = useState<{ title: string; tasks: Task[] } | null>(null)
  const [openTask, setOpenTask] = useState<Task | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const open = openTasks(state)

  function reportExport(): ViewExport {
    if (tab === 'exception') {
      const rows: (string | number)[][] = []
      const add = (section: string, items: [string, string | number][]) => items.forEach(([item, detail]) => rows.push([section, item, detail]))
      add('Tasks overdue', overdueTasks.map(t => [t.title, `${daysSince(t.due!)}d late`]))
      add('Contacts past cadence', overdueContacts.map(p => [p.name, `${personOverdueBy(p, state.settings)}d past target`]))
      add('Waiting-on gone quiet', waitingQuiet.map(t => [t.title, `${t.waitingOn ?? 'someone'} · ${daysSince(t.waitingSince ?? t.created)}d silent`]))
      add('Stalled projects', stalled.map(p => [p.name, `no activity ${daysSince(p.lastActivity)}d`]))
      add('No due date', noDue.map(t => [t.title, t.priority]))
      add('Stuck in progress > 7d', stuck.map(t => [t.title, `${daysSince(t.created)}d old`]))
      return { title: 'Exception report — what needs attention', headers: ['Report', 'Item', 'Detail'], rows, filenameBase: 'daybook-exceptions' }
    }
    const rows: (string | number)[][] = [
      ['Completed · this week', doneThisWeek],
      ['Completed · previous week', donePrevWeek],
      ['Completed on time (90d)', `${onTimePct}% (${onTime.length}/${withDue.length})`],
      ['Completed late (90d)', late.length],
      ['Avg. days late (when late)', avgLate],
      ...byArea.map(x => [`Open tasks · ${x.a.name}`, x.n] as (string | number)[]),
      ...byPriority.map(x => [`Priority · ${x.p}`, x.n] as (string | number)[]),
      ...byTier.map(x => [`Contacts · ${x.name}`, x.n] as (string | number)[]),
    ]
    return { title: 'Standard report', headers: ['Metric', 'Count'], rows, filenameBase: 'daybook-report' }
  }

  // ---- standard data
  const byArea = state.areas.filter(a => a.active).map(a => ({ a, n: open.filter(t => t.areaId === a.id).length }))
  const maxArea = Math.max(1, ...byArea.map(x => x.n))
  const byPriority = (['P0', 'P1', 'P2', 'P3'] as const).map(p => ({ p, n: open.filter(t => t.priority === p).length }))
  const byTier = resolveTiers(state.settings).map(t => ({ id: t.id, name: t.name, color: t.color, n: state.people.filter(p => p.tier === t.id).length }))
  const callDays = [...Array(7)].map((_, i) => {
    const d = daysSince
    void d
    const date = new Date(Date.now() - (6 - i) * 86400000).toISOString().slice(0, 10)
    return { date, n: state.interactions.filter(x => x.date === date && (x.channel === 'call' || x.channel === 'whatsapp')).length }
  })
  const vendorRows = state.vendors.map(v => ({
    v,
    open: open.filter(t => t.vendorId === v.id).length,
    all: state.tasks.filter(t => t.vendorId === v.id).length,
  }))

  // ---- throughput & delays (built on each task's completedAt — stamped the day it's checked off) ----
  const completedTasks = state.tasks.filter(t => t.status === 'done' && !!t.completedAt)
  // Tasks finished per day, last 14 days — a plain "what did I actually get done, and when" chart.
  const completedDays = [...Array(14)].map((_, i) => {
    const date = new Date(Date.now() - (13 - i) * 86400000).toISOString().slice(0, 10)
    return { date, n: completedTasks.filter(t => t.completedAt === date).length }
  })
  const maxDone = Math.max(1, ...completedDays.map(d => d.n))
  const doneThisWeek = completedDays.slice(7).reduce((s, d) => s + d.n, 0)
  const donePrevWeek = completedDays.slice(0, 7).reduce((s, d) => s + d.n, 0)
  const doneThisWeekTasks = completedTasks.filter(t => daysSince(t.completedAt!) <= 6)
  // Delay analysis — of tasks completed in the last 90 days that HAD a due date, how many landed on
  // time vs late, and by how much. Positive daysBetween(due → completed) means finished after due.
  const recentDone = completedTasks.filter(t => daysSince(t.completedAt!) <= 90)
  const withDue = recentDone.filter(t => !!t.due).map(t => ({ t, late: daysBetween(t.due!, t.completedAt!) }))
  const onTime = withDue.filter(x => x.late <= 0)
  const late = withDue.filter(x => x.late > 0)
  const onTimePct = withDue.length ? Math.round((onTime.length / withDue.length) * 100) : 0
  const avgLate = late.length ? Math.round((late.reduce((s, x) => s + x.late, 0) / late.length) * 10) / 10 : 0
  const worstLate = [...late].sort((a, b) => b.late - a.late).slice(0, 5)

  // ---- exception data
  const overdueTasks = open.filter(isOverdue)
  const noDue = open.filter(t => !t.due && t.priority !== 'P3')
  const stuck = open.filter(t => t.status === 'in-progress' && daysSince(t.created) > 7)
  const waitingQuiet = open.filter(t => t.status === 'waiting' && daysSince(t.waitingSince ?? t.created) >= 5)
  const overdueContacts = state.people.filter(p => personOverdueBy(p, state.settings) > 0)
  const stalled = stalledProjects(state)
  const subsTracker = state.trackers.find(t => t.id === 'trk_subs')
  const renewingSoon = state.entries.filter(e => {
    if (e.trackerId !== 'trk_subs') return false
    const r = e.values['renewal']
    return typeof r === 'string' && r >= today() && daysSince(r) >= -14
  })
  const noRenewal = state.entries.filter(e => e.trackerId === 'trk_subs' && e.values['status'] !== 'Cancelled' && !e.values['renewal'])

  // ---- KPI summary (the "key numbers", each one a drill-through into its tasks) ----
  const dueThisWeek = open.filter(t => t.due && daysBetween(today(), t.due) >= 0 && daysBetween(today(), t.due) <= 7)
  const lateTasks = late.map(x => x.t)
  // "Needs attention" = the union of the exception task lists, de-duplicated (a task can be both
  // overdue and stuck, so count it once).
  const needsAttention = Array.from(new Map([...overdueTasks, ...stuck, ...waitingQuiet, ...noDue].map(t => [t.id, t])).values())
  const weekTrend = doneThisWeek - donePrevWeek

  const kpis: { label: string; value: React.ReactNode; sub?: string; tone?: 'good' | 'bad' | 'warn'; trend?: number; tint: string; tasks: Task[]; drillTitle: string }[] = [
    { label: 'Open tasks', value: open.length, tint: '220 70% 56%', tasks: open, drillTitle: 'All open tasks' },
    { label: 'Overdue', value: overdueTasks.length, tone: overdueTasks.length ? 'bad' : 'good', tint: '8 68% 54%', tasks: overdueTasks, drillTitle: 'Overdue tasks' },
    { label: 'Due this week', value: dueThisWeek.length, tone: dueThisWeek.length ? 'warn' : undefined, tint: '38 82% 52%', tasks: dueThisWeek, drillTitle: 'Due in the next 7 days' },
    { label: 'Done this week', value: doneThisWeek, trend: weekTrend, tone: 'good', sub: 'vs last week', tint: '152 44% 42%', tasks: doneThisWeekTasks, drillTitle: 'Completed in the last 7 days' },
    { label: 'On time (90d)', value: withDue.length ? `${onTimePct}%` : '—', tone: withDue.length ? (onTimePct >= 70 ? 'good' : 'bad') : undefined, tint: '185 55% 44%', sub: late.length ? `${late.length} late` : 'all on time', tasks: lateTasks, drillTitle: 'Completed late (last 90 days)' },
    { label: 'Needs attention', value: needsAttention.length, tone: needsAttention.length ? 'warn' : 'good', tint: '265 56% 60%', sub: 'overdue · stuck · waiting · undated', tasks: needsAttention, drillTitle: 'Tasks needing attention' },
  ]

  return (
    <div className="grid grid-cols-1 gap-4">
      {/* ── Key summary: the headline numbers, always visible. Click any card to drill into its tasks. */}
      <section>
        <div className="flex items-center justify-between gap-2 mb-2">
          <SectionTitle>Key summary</SectionTitle>
          <span className="text-[11px] text-muted-foreground">as of {fmtDate(today())}</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {kpis.map(k => (
            <Kpi key={k.label} label={k.label} value={k.value} sub={k.sub} tone={k.tone} trend={k.trend} tint={k.tint}
              onClick={() => setDrill({ title: k.drillTitle, tasks: k.tasks })} />
          ))}
        </div>
      </section>

      <div className="flex items-center gap-1">
        {(['exception', 'standard'] as const).map(t => (
          <button key={t} onClick={() => setTab(t)} className={cn('px-3 py-1.5 text-[12.5px] border rounded-sm capitalize', tab === t ? 'bg-primary text-primary-foreground border-primary' : 'border-transparent hover:border-border hover:bg-accent')}>
            {t === 'exception' ? 'Exception — what needs attention' : 'Standard reports'}
          </button>
        ))}
        <ExportMenu getData={reportExport} className="h-8 ml-auto" />
      </div>

      {tab === 'exception' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <ExceptionCard title={`Tasks overdue (${overdueTasks.length})`} tone="bad" rows={overdueTasks.map(t => [t.title, `${daysSince(t.due!)}d late`])} empty="Nothing overdue." onOpen={overdueTasks.length ? () => setDrill({ title: 'Overdue tasks', tasks: overdueTasks }) : undefined} />
          <ExceptionCard title={`Contacts past cadence (${overdueContacts.length})`} tone="bad" rows={overdueContacts.map(p => [p.name, `${personOverdueBy(p, state.settings)}d past target`])} empty="Everyone within cadence." />
          <ExceptionCard title={`Waiting-on gone quiet (${waitingQuiet.length})`} rows={waitingQuiet.map(t => [t.title, `${t.waitingOn ?? 'someone'} · ${daysSince(t.waitingSince ?? t.created)}d silent`])} empty="No chases needed." onOpen={waitingQuiet.length ? () => setDrill({ title: 'Waiting-on gone quiet', tasks: waitingQuiet }) : undefined} />
          <ExceptionCard title={`Stalled projects (${stalled.length})`} rows={stalled.map(p => [p.name, `no activity ${daysSince(p.lastActivity)}d`])} empty="All projects moving." />
          <ExceptionCard title={`Tasks with no due date (${noDue.length})`} rows={noDue.map(t => [t.title, t.priority])} empty="Everything is dated." onOpen={noDue.length ? () => setDrill({ title: 'Tasks with no due date', tasks: noDue }) : undefined} />
          <ExceptionCard title={`Stuck in progress > 7d (${stuck.length})`} rows={stuck.map(t => [t.title, `${daysSince(t.created)}d old`])} empty="Nothing languishing." onOpen={stuck.length ? () => setDrill({ title: 'Stuck in progress > 7 days', tasks: stuck }) : undefined} />
          {subsTracker && <ExceptionCard title={`Subscriptions renewing ≤ 14d (${renewingSoon.length})`} rows={renewingSoon.map(e => [String(e.values['service']), `renews ${fmtDate(String(e.values['renewal']))} · £${e.values['cost']}`])} empty="No renewals imminent." />}
          {subsTracker && <ExceptionCard title={`Policies with no renewal date (${noRenewal.length})`} rows={noRenewal.map(e => [String(e.values['service']), 'no date on file'])} empty="All dated." />}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Tasks finished by date — built from each task's completedAt (stamped the day you tick it
              off), so this is a real record of throughput, not an estimate. */}
          <section className="border border-border bg-card shadow-sm rounded-lg p-4 sm:col-span-2">
            <SectionTitle>Tasks completed — last 14 days</SectionTitle>
            <div className="flex items-baseline gap-3 mb-2 text-[12px] text-muted-foreground">
              <span><b className="text-foreground tabular">{doneThisWeek}</b> this week</span>
              <span><b className="text-foreground tabular">{donePrevWeek}</b> the week before</span>
              {donePrevWeek > 0 && (
                <span className={cn(doneThisWeek >= donePrevWeek ? 'text-[hsl(152_35%_36%)]' : 'text-[hsl(8_60%_45%)]')}>
                  {doneThisWeek >= donePrevWeek ? '▲' : '▼'} {Math.abs(doneThisWeek - donePrevWeek)}
                </span>
              )}
            </div>
            <div className="flex items-end gap-1.5 h-28">
              {completedDays.map(({ date, n }) => (
                <div key={date} className="flex-1 flex flex-col items-center gap-1" title={`${fmtDate(date)} · ${n} completed`}>
                  <div className="w-full flex flex-col justify-end h-full">
                    <div className="w-full rounded-sm bg-[hsl(152_25%_38%)]" style={{ height: `${(n / maxDone) * 100}%`, minHeight: n ? 6 : 2 }} />
                  </div>
                  <span className="text-[9.5px] text-muted-foreground tabular">{date.slice(8)}</span>
                </div>
              ))}
            </div>
          </section>

          {/* Delay analysis — of tasks completed in the last 90 days that had a due date, how many
              were finished on time vs late, and the average slip. */}
          <section className="border border-border bg-card shadow-sm rounded-lg p-4 sm:col-span-2">
            <SectionTitle>Completion timeliness — last 90 days</SectionTitle>
            {withDue.length === 0 ? (
              <p className="text-[12.5px] text-muted-foreground italic">No dated tasks completed in the last 90 days yet — finish a task that had a due date and its on-time/late split shows here.</p>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <Stat label="On time" value={`${onTimePct}%`} tone="good" />
                  <Stat label="On time" value={onTime.length} sub="tasks" />
                  <Stat label="Late" value={late.length} sub="tasks" tone={late.length ? 'bad' : undefined} onClick={late.length ? () => setDrill({ title: 'Completed late (last 90 days)', tasks: lateTasks }) : undefined} />
                  <Stat label="Avg. slip" value={avgLate ? `${avgLate}d` : '—'} sub="when late" tone={avgLate ? 'bad' : undefined} />
                </div>
                <div className="mt-3 h-2.5 w-full rounded-full overflow-hidden bg-[hsl(8_50%_88%)] flex">
                  <div className="h-full bg-[hsl(152_30%_40%)]" style={{ width: `${onTimePct}%` }} title={`${onTime.length} on time`} />
                </div>
                {worstLate.length > 0 && (
                  <div className="mt-3">
                    <div className="text-[10.5px] uppercase tracking-wide text-muted-foreground mb-1">Biggest slips</div>
                    <div className="grid grid-cols-1 gap-0.5">
                      {worstLate.map(({ t, late: d }) => (
                        <button key={t.id} onClick={() => setOpenTask(t)} className="flex items-center justify-between gap-3 text-[12.5px] py-0.5 border-b border-border/50 last:border-0 text-left hover:text-[hsl(17_63%_47%)]">
                          <span className="truncate">{t.title}</span>
                          <span className="shrink-0 tabular text-[hsl(8_60%_41%)]">{d}d late</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </section>

          <section className="border border-border bg-card shadow-sm rounded-lg p-4">
            <SectionTitle>Open tasks by area</SectionTitle>
            <div className="grid grid-cols-1 gap-2">
              {byArea.map(({ a, n }) => (
                <button key={a.id} disabled={!n} onClick={() => setDrill({ title: `Open · ${a.name}`, tasks: open.filter(t => t.areaId === a.id) })} className="flex items-center gap-2.5 text-[12.5px] text-left enabled:hover:opacity-80 disabled:cursor-default">
                  <span className="w-28 truncate">{a.name}</span>
                  <div className="flex-1 h-4 bg-muted overflow-hidden rounded-sm">
                    <div className="h-full" style={{ width: `${(n / maxArea) * 100}%`, background: a.color }} />
                  </div>
                  <span className="tabular w-5 text-right">{n}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="border border-border bg-card shadow-sm rounded-lg p-4">
            <SectionTitle>Calls made — last 7 days vs goal ({state.settings.callGoal}/day)</SectionTitle>
            <div className="flex items-end gap-1.5 h-28">
              {callDays.map(({ date, n }) => (
                <div key={date} className="flex-1 flex flex-col items-center gap-1">
                  <div className="w-full flex flex-col justify-end h-full">
                    <div className={cn('w-full rounded-sm', n >= state.settings.callGoal ? 'bg-[hsl(152_25%_38%)]' : 'bg-[hsl(40_45%_65%)]')} style={{ height: `${Math.min(100, (n / (state.settings.callGoal * 1.5)) * 100)}%`, minHeight: n ? 6 : 2 }} />
                  </div>
                  <span className="text-[9.5px] text-muted-foreground tabular">{date.slice(8)}</span>
                </div>
              ))}
            </div>
            <div className="border-t border-dashed border-[hsl(8_50%_55%)] -mt-14 mb-14 relative">
              <span className="absolute right-0 -top-4 text-[9.5px] text-[hsl(8_50%_45%)]">goal</span>
            </div>
          </section>
          <section className="border border-border bg-card shadow-sm rounded-lg p-4">
            <SectionTitle>Tasks by priority</SectionTitle>
            <div className="grid grid-cols-1 gap-2">
              {byPriority.map(({ p, n }) => (
                <button key={p} disabled={!n} onClick={() => setDrill({ title: `Open · priority ${p}`, tasks: open.filter(t => t.priority === p) })} className="flex items-center gap-2.5 text-[12.5px] text-left enabled:hover:opacity-80 disabled:cursor-default">
                  <span className="w-10 font-medium" style={{ color: PRI_COLOR[p] }}>{p}</span>
                  <div className="flex-1 h-4 bg-muted overflow-hidden rounded-sm">
                    <div className="h-full" style={{ width: `${(n / Math.max(1, ...byPriority.map(x => x.n))) * 100}%`, background: PRI_COLOR[p] }} />
                  </div>
                  <span className="tabular w-5 text-right">{n}</span>
                </button>
              ))}
            </div>
          </section>
          <section className="border border-border bg-card shadow-sm rounded-lg p-4">
            <SectionTitle>Contacts by tier</SectionTitle>
            <div className="grid grid-cols-1 gap-2">
              {byTier.map(({ id, name, color, n }) => (
                <div key={id} className="flex items-center gap-2.5 text-[12.5px]">
                  <span className="w-24 truncate inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full shrink-0" style={{ background: color }} />{name}</span>
                  <div className="flex-1 h-4 bg-muted overflow-hidden rounded-sm">
                    <div className="h-full" style={{ width: `${(n / Math.max(1, ...byTier.map(x => x.n))) * 100}%`, background: color }} />
                  </div>
                  <span className="tabular w-5 text-right">{n}</span>
                </div>
              ))}
            </div>
          </section>
          <section className="border border-border bg-card shadow-sm rounded-lg p-4 sm:col-span-2">
            <SectionTitle>Vendors — open items and history</SectionTitle>
            <div className="overflow-x-auto">
            <table className="w-full text-[12.5px]">
              <thead>
                <tr className="text-left text-[10.5px] uppercase tracking-wide text-muted-foreground border-b border-border">
                  <th className="py-1.5 font-semibold">Vendor</th><th className="font-semibold">Category</th><th className="font-semibold">Open items</th><th className="font-semibold">Ever used</th><th className="font-semibold">Rating</th>
                </tr>
              </thead>
              <tbody>
                {vendorRows.map(({ v, open: o, all }) => (
                  <tr key={v.id} className="border-b border-border/60 last:border-0">
                    <td className="py-1.5 font-medium">{v.name}</td>
                    <td className="text-muted-foreground">{v.category}</td>
                    <td className="tabular">{o}</td>
                    <td className="tabular">{all}</td>
                    <td>{'★'.repeat(v.rating ?? 0)}<span className="text-border">{'★'.repeat(5 - (v.rating ?? 0))}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </section>
          <section className="border border-border bg-card shadow-sm rounded-lg p-4 sm:col-span-2">
            <SectionTitle>Collections — total monthly cost of active subscriptions</SectionTitle>
            <p className="font-display text-3xl font-semibold tabular">
              £{state.entries.filter(e => e.trackerId === 'trk_subs' && e.values['status'] === 'Active').reduce((sum, e) => sum + Number(e.values['cost'] ?? 0), 0).toFixed(2)}
              <span className="text-sm text-muted-foreground font-normal"> / month — currency columns roll up with no extra setup</span>
            </p>
          </section>

          {/* Every tracker at a glance — so a report exists for Movies, Books, TV Series, Dates,
              Notes, Ideas and anything else the person adds, not just the built-in Subscriptions
              one above. Groups by collection, counts entries, and breaks down by the tracker's
              own status column when it has one. */}
          <section className="border border-border bg-card shadow-sm rounded-lg p-4 sm:col-span-2">
            <SectionTitle>Collections — every tracker at a glance</SectionTitle>
            {state.trackers.filter(t => t.active).length === 0 && (
              <p className="text-[12.5px] text-muted-foreground italic">No trackers yet — add one under Settings → Notes &amp; Collections.</p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-1">
              {state.trackers.filter(t => t.active).map(t => {
                const es = state.entries.filter(e => e.trackerId === t.id)
                const col = state.collections.find(c => c.id === t.collectionId)
                const statusCol = t.columns.find(c => c.type === 'status')
                const breakdown = statusCol?.options
                  ?.map(opt => ({ opt, n: es.filter(e => e.values[statusCol.key] === opt).length }))
                  .filter(x => x.n > 0)
                return (
                  <div key={t.id} className="py-1.5 border-b border-border/50">
                    <div className="flex items-baseline justify-between gap-3">
                      <span className="text-[13px] font-medium truncate">
                        {col && <span className="text-muted-foreground font-normal">{col.name} · </span>}{t.name}
                      </span>
                      <span className="text-[12px] tabular text-muted-foreground shrink-0">{es.length} {es.length === 1 ? 'entry' : 'entries'}</span>
                    </div>
                    {breakdown && breakdown.length > 0 && (
                      <div className="text-[11.5px] text-muted-foreground mt-0.5">
                        {breakdown.map(b => `${b.opt}: ${b.n}`).join(' · ')}
                      </div>
                    )}
                  </div>
                )
              })}
            </div>
          </section>
        </div>
      )}
      <p className="text-[11.5px] text-muted-foreground">Tap any KPI card or breakdown bar to drill through to the tasks behind it; each one opens the full task.</p>

      {/* ── Drill-through: the list behind a clicked number, then straight into the task itself. */}
      <Dialog open={!!drill} onOpenChange={o => { if (!o) setDrill(null) }}>
        <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{drill?.title} {drill ? `(${drill.tasks.length})` : ''}</DialogTitle>
          </DialogHeader>
          <div className="grid grid-cols-1 gap-0.5">
            {drill && drill.tasks.length === 0 && <p className="text-[12.5px] text-muted-foreground italic py-2">Nothing here right now.</p>}
            {drill?.tasks.map(t => (
              <TaskRow key={t.id} task={t} onOpen={tt => { setDrill(null); setOpenTask(tt) }} />
            ))}
          </div>
        </DialogContent>
      </Dialog>
      <TaskDetail task={openTask} onClose={() => setOpenTask(null)} onEdit={t => { setOpenTask(null); setEditTask(t) }} />
      <TaskDialog open={!!editTask} onClose={() => setEditTask(null)} task={editTask} />
    </div>
  )
}

// One headline number. Clickable when it has a drill-through; shows a trend arrow when given.
function Kpi({ label, value, sub, tone, trend, tint, onClick }: {
  label: string; value: React.ReactNode; sub?: string; tone?: 'good' | 'bad' | 'warn'; trend?: number; tint?: string; onClick?: () => void
}) {
  // Tone (state) colors the number when present; otherwise the tile's own tint does, so the
  // summary row reads as a colourful dashboard rather than a grid of white cards.
  const color = tone === 'good' ? 'text-[hsl(152_35%_34%)]' : tone === 'bad' ? 'text-[hsl(8_60%_41%)]' : tone === 'warn' ? 'text-[hsl(32_70%_42%)]' : ''
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      style={tint ? { background: `hsl(${tint} / 0.07)`, borderColor: `hsl(${tint} / 0.35)` } : undefined}
      className="group relative overflow-hidden text-left rounded-lg border border-border bg-card shadow-sm px-3.5 py-3 pt-3.5 enabled:hover:shadow-md disabled:cursor-default transition-shadow">
      {tint && <span className="absolute inset-x-0 top-0 h-1" style={{ background: `hsl(${tint})` }} />}
      <div className="flex items-baseline gap-1.5">
        <span className={cn('font-display text-[26px] font-semibold tabular leading-none', color)} style={!color && tint ? { color: `hsl(${tint})` } : undefined}>{value}</span>
        {typeof trend === 'number' && trend !== 0 && (
          <span className={cn('text-[11px] font-medium tabular', trend > 0 ? 'text-[hsl(152_35%_36%)]' : 'text-[hsl(8_60%_45%)]')}>
            {trend > 0 ? '▲' : '▼'}{Math.abs(trend)}
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-center gap-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        <span className="truncate">{label}</span>
        {onClick && <ChevronRight className="h-3 w-3 shrink-0 opacity-0 group-enabled:group-hover:opacity-60 transition-opacity" />}
      </div>
      {sub && <div className="text-[10.5px] text-muted-foreground/80 mt-0.5 truncate">{sub}</div>}
    </button>
  )
}

function Stat({ label, value, sub, tone, onClick }: { label: string; value: React.ReactNode; sub?: string; tone?: 'good' | 'bad'; onClick?: () => void }) {
  const color = tone === 'good' ? 'text-[hsl(152_35%_34%)]' : tone === 'bad' ? 'text-[hsl(8_60%_41%)]' : 'text-foreground'
  return (
    <button type="button" onClick={onClick} disabled={!onClick} className="rounded-md border border-border bg-muted/30 px-3 py-2 text-left w-full enabled:hover:bg-muted/60 disabled:cursor-default transition-colors">
      <div className={cn('font-display text-[22px] font-semibold tabular leading-none', color)}>{value}</div>
      <div className="text-[10.5px] uppercase tracking-wide text-muted-foreground mt-1">{label}{sub ? ` · ${sub}` : ''}</div>
    </button>
  )
}

function ExceptionCard({ title, rows, empty, tone, onOpen }: { title: string; rows: [string, string][]; empty: string; tone?: 'bad'; onOpen?: () => void }) {
  return (
    <section className="border border-border bg-card shadow-sm rounded-lg">
      <div className={cn('px-4 py-2.5 border-b border-border text-[12.5px] font-semibold flex items-center justify-between gap-2', tone === 'bad' && rows.length > 0 && 'text-[hsl(8_60%_41%)]')}>
        <span>{title}</span>
        {onOpen && <button type="button" onClick={onOpen} className="text-[11px] font-normal text-muted-foreground hover:text-foreground inline-flex items-center gap-0.5">Open all<ChevronRight className="h-3 w-3" /></button>}
      </div>
      <div className="px-4 py-2">
        {rows.length === 0 && <p className="text-[12.5px] text-muted-foreground italic py-1">{empty}</p>}
        {rows.slice(0, 6).map(([a, b], i) => (
          <div key={i} className="flex justify-between gap-3 py-1 border-b border-border/50 last:border-0 text-[12.5px]">
            <span className="truncate">{a}</span>
            <span className="text-muted-foreground tabular shrink-0">{b}</span>
          </div>
        ))}
        {rows.length > 6 && (
          onOpen
            ? <button type="button" onClick={onOpen} className="text-[11px] text-[hsl(17_63%_47%)] hover:underline pt-1">+ {rows.length - 6} more — open all</button>
            : <p className="text-[11px] text-muted-foreground pt-1">+ {rows.length - 6} more</p>
        )}
      </div>
    </section>
  )
}
