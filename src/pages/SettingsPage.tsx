import React, { useState } from 'react'
import { toast } from 'sonner'
import { ArrowDownAZ, Check, ChevronDown, ChevronRight, ChevronUp, Download, GripVertical, Plus, Trash2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { SearchableSelect, SearchableSelectOption } from '@/components/ui/searchable-select'
import { ColorPicker } from '@/components/ui/color-picker'
import { fallbackDot } from '@/lib/colors'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { ColumnType, PriorityScheme, Tracker, TrackerColumn, resolveTiers } from '@/lib/model'
import { actionUsage, categoryUsage, composeLunchCheckinText, composeMorningBriefText, useStore } from '@/lib/store'
import { Cloud } from '@/lib/cloud'
import { THEMES } from '@/lib/themes'
import { backupSummary, exportData, parseBackup } from '@/lib/backup'
import { planStatus, FREE_FEATURES, PRO_FEATURES, PRO_PRICE_MONTHLY } from '@/lib/entitlements'
import type { AppState } from '@/lib/model'

const AI_PROVIDER_LABEL: Record<string, string> = { grok: 'Grok (xAI)', openai: 'OpenAI', anthropic: 'Anthropic' }
const AI_MODEL_HINT: Record<string, string> = { grok: 'grok-2-latest', openai: 'gpt-4o-mini', anthropic: 'claude-haiku-4-5' }

const COLUMN_TYPE_LABELS: Record<ColumnType, string> = {
  text: 'Text', longtext: 'Long text', number: 'Number', currency: 'Currency (£)', date: 'Date',
  select: 'Single choice', multiselect: 'Multiple choice', checkbox: 'Checkbox (yes/no)',
  rating: 'Rating (1–5)', url: 'Link (URL)', status: 'Status (also drives the board view)',
}
const OPTIONS_TYPES: ColumnType[] = ['select', 'multiselect', 'status']

// A handful of timezones surfaced first in the picker (Craig's own + the ones most Daybook
// users are likely to want), then the full IANA list alphabetically underneath. Built once at
// module load. `Intl.supportedValuesOf` is a modern-browser API not yet in this TS lib target,
// hence the cast; the curated fallback keeps the picker usable if it's ever unavailable.
const TIMEZONE_OPTIONS: SearchableSelectOption[] = (() => {
  const common = [
    'Europe/London', 'Asia/Jerusalem', 'America/New_York', 'America/Chicago',
    'America/Denver', 'America/Los_Angeles', 'Europe/Paris', 'Europe/Berlin',
    'Asia/Dubai', 'Asia/Kolkata', 'Asia/Tokyo', 'Australia/Sydney', 'UTC',
  ]
  let all: string[]
  try {
    const supported = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf
    all = supported ? supported('timeZone') : []
  } catch { all = [] }
  if (!all.length) all = [...common]
  const rest = all.filter(z => !common.includes(z)).sort()
  const ordered = [...common.filter(z => all.includes(z) || common.includes(z)), ...rest]
  const seen = new Set<string>()
  return ordered
    .filter(z => (seen.has(z) ? false : (seen.add(z), true)))
    .map(z => ({ value: z, label: z.replace(/_/g, ' ') }))
})()
const TIMEZONE_POPULAR_COUNT = 13

function slugKey(name: string, existing: string[]): string {
  const base = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'field'
  let key = base, i = 2
  while (existing.includes(key)) { key = `${base}_${i}`; i++ }
  return key
}

// Settings are grouped into categories shown as tabs, so the page is navigable instead of one long
// scroll. Each Section declares its category and hides itself unless that tab is active.
const SETTINGS_CATS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'contacts', label: 'Contacts' },
  { id: 'collections', label: 'Notes & Collections' },
  { id: 'channels', label: 'Integrations' },
  { id: 'features', label: 'Features & account' },
] as const
const SettingsCatCtx = React.createContext<string>('appearance')
// Elegant green/grey scheme for the Settings page: headers in forest green, sub-headers in warm
// taupe-grey. Mid-lightness so both stay legible on light cards and dark themes.
const SETTINGS_HEAD = 'hsl(150 30% 36%)'  // forest green — section headers + the active tab fill
const SETTINGS_SUB = 'hsl(26 15% 50%)'    // warm taupe-grey — sub-headers

function Section({ title, sub, cat, children }: { title: string; sub?: string; cat?: string; children: React.ReactNode }) {
  const active = React.useContext(SettingsCatCtx)
  if (cat && active !== cat) return null
  // Two-tier colour: every section HEADER is one colour (forest green), every SUB-header the
  // same second colour (warm taupe-grey) — consistent across the whole page, over a soft cream band.
  return (
    <section className="border border-border bg-card shadow-sm rounded-lg overflow-hidden">
      <div className="px-4 py-3 border-b border-border bg-muted/50">
        <h2 className="flex items-center gap-2">
          <span className="inline-block w-[3px] h-[15px] rounded-full shrink-0" style={{ background: SETTINGS_HEAD }} aria-hidden="true" />
          <span className="font-display text-[15.5px] font-semibold tracking-tight" style={{ color: SETTINGS_HEAD }}>{title}</span>
        </h2>
        {sub && <p className="text-[11.5px] mt-1 pl-[11px]" style={{ color: SETTINGS_SUB }}>{sub}</p>}
      </div>
      <div className="px-4 py-3.5 grid grid-cols-1 gap-3">{children}</div>
    </section>
  )
}

// Up/down nudge control for the reorderable Settings lists (Focus areas, Categories, Actions).
function ReorderArrows({ onUp, onDown }: { onUp: () => void; onDown: () => void }) {
  return (
    <div className="flex flex-col shrink-0 -my-1 text-muted-foreground/70">
      <button type="button" onClick={onUp} title="Move up" className="h-3.5 grid place-items-center hover:text-foreground"><ChevronUp className="h-3.5 w-3.5" /></button>
      <button type="button" onClick={onDown} title="Move down" className="h-3.5 grid place-items-center hover:text-foreground"><ChevronDown className="h-3.5 w-3.5" /></button>
    </div>
  )
}

function TrackerSetupRow({ tracker, expanded, onToggle, onUpdate, onUp, onDown, onDragStart, onDragOver, onDrop, dragging }: {
  tracker: Tracker
  expanded: boolean
  onToggle: () => void
  onUpdate: (patch: Partial<Tracker>) => void
  onUp?: () => void
  onDown?: () => void
  onDragStart?: () => void
  onDragOver?: (e: React.DragEvent) => void
  onDrop?: (e: React.DragEvent) => void
  dragging?: boolean
}) {
  const columns = tracker.columns
  const setColumns = (next: TrackerColumn[]) => onUpdate({ columns: next })
  const updateColumn = (key: string, patch: Partial<TrackerColumn>) => setColumns(columns.map(c => c.key === key ? { ...c, ...patch } : c))

  function addColumn() {
    const name = `Field ${columns.length + 1}`
    setColumns([...columns, { key: slugKey(name, columns.map(c => c.key)), name, type: 'text' }])
  }
  function removeColumn(key: string) {
    if (columns.length <= 1) { toast.error('A tracker needs at least one field'); return }
    const wasTitle = columns.find(c => c.key === key)?.isTitle
    let next = columns.filter(c => c.key !== key)
    if (wasTitle && next.length) next = next.map((c, i) => i === 0 ? { ...c, isTitle: true } : c)
    setColumns(next)
  }
  const setTitle = (key: string) => setColumns(columns.map(c => ({ ...c, isTitle: c.key === key })))

  // A single-choice, status, or checkbox column is a valid conditional-visibility target as
  // soon as it exists — it doesn't need its options filled in first. Requiring that up front
  // was the bug: a freshly-added Status field with no options typed in yet couldn't be picked
  // as a dependency at all, so "Only show when" looked entirely missing on any new tracker
  // (built-in ones like Movies only ever look "complete" because their Status field already
  // has options saved). The value picker below falls back to free text when the target
  // doesn't have options yet, so setting this up never has to happen in a fixed order.
  // Multi-select is deliberately excluded — a multi-value field doesn't have a single "equals"
  // to compare against, so it can't gate another field the way a single choice/status/checkbox
  // can (a task can be tagged several platforms at once; there's no one value to match on).
  const optionColumns = columns.filter(c => c.type === 'select' || c.type === 'status' || c.type === 'checkbox')

  return (
    <div
      onDragOver={onDragOver}
      onDrop={onDrop}
      className={cn('border border-border rounded-sm bg-background transition-shadow', !tracker.active && 'opacity-60', dragging && 'opacity-40 ring-1 ring-primary')}
    >
      <div className="flex items-center gap-1.5 px-2 py-1.5">
        {/* Drag handle to reorder, plus up/down arrows as a reliable fallback. */}
        <span
          draggable={!!onDragStart}
          onDragStart={e => { e.dataTransfer.effectAllowed = 'move'; onDragStart?.() }}
          title="Drag to reorder"
          className={cn('shrink-0 text-muted-foreground/60', onDragStart ? 'cursor-grab active:cursor-grabbing hover:text-foreground' : 'opacity-0')}
        >
          <GripVertical className="h-3.5 w-3.5" />
        </span>
        {(onUp || onDown) && <ReorderArrows onUp={() => onUp?.()} onDown={() => onDown?.()} />}
        <button onClick={onToggle} className="text-muted-foreground hover:text-foreground shrink-0">
          {expanded ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
        </button>
        <Input value={tracker.name} onChange={e => onUpdate({ name: e.target.value })} className="h-7 flex-1 text-[12.5px]" />
        <Select value={tracker.defaultView} onValueChange={v => onUpdate({ defaultView: v as Tracker['defaultView'] })}>
          <SelectTrigger className="h-7 w-[92px] text-[11px] shrink-0"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="table">Table</SelectItem>
            <SelectItem value="board">Board</SelectItem>
            <SelectItem value="gallery">Gallery</SelectItem>
          </SelectContent>
        </Select>
        <Button
          variant="outline" size="sm" className="h-7 text-[11px] px-2 shrink-0"
          onClick={() => { onUpdate({ active: !tracker.active }); toast(tracker.active ? `${tracker.name} archived` : `${tracker.name} restored`) }}
        >
          {tracker.active ? 'Archive' : 'Restore'}
        </Button>
        <button onClick={onToggle} className="text-[11px] text-muted-foreground shrink-0 underline underline-offset-2 hover:text-foreground">
          {columns.length} field{columns.length === 1 ? '' : 's'}
        </button>
      </div>
      {expanded && (
        <div className="border-t border-border p-2 grid grid-cols-1 gap-2">
          {columns.map(c => (
            <div key={c.key} className="grid grid-cols-1 gap-1.5 border border-border/70 rounded-sm p-2 bg-accent/20">
              <div className="flex items-center gap-1.5">
                <Input value={c.name} onChange={e => updateColumn(c.key, { name: e.target.value })} className="h-7 flex-1 text-[12px]" />
                <Select
                  value={c.type}
                  onValueChange={v => updateColumn(c.key, {
                    type: v as ColumnType,
                    options: OPTIONS_TYPES.includes(v as ColumnType) ? (c.options ?? []) : undefined,
                  })}
                >
                  <SelectTrigger className="h-7 w-[168px] text-[11px] shrink-0"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(Object.keys(COLUMN_TYPE_LABELS) as ColumnType[]).map(t => <SelectItem key={t} value={t}>{COLUMN_TYPE_LABELS[t]}</SelectItem>)}
                  </SelectContent>
                </Select>
                <button title="Remove field" className="text-muted-foreground hover:text-[hsl(8_60%_41%)] shrink-0" onClick={() => removeColumn(c.key)}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {OPTIONS_TYPES.includes(c.type) && (
                <Input
                  placeholder="Options, comma-separated (e.g. To watch, Watching, Watched)"
                  value={(c.options ?? []).join(', ')}
                  onChange={e => updateColumn(c.key, { options: e.target.value.split(',').map(o => o.trim()).filter(Boolean) })}
                  className="h-7 text-[11.5px]"
                />
              )}
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="radio" name={`title-${tracker.id}`} checked={!!c.isTitle} onChange={() => setTitle(c.key)} className="accent-[hsl(var(--primary))]" />
                  Title field
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input type="checkbox" checked={!!c.required} onChange={e => updateColumn(c.key, { required: e.target.checked })} className="accent-[hsl(var(--primary))]" />
                  Required
                </label>
              </div>
              {optionColumns.some(oc => oc.key !== c.key) ? (
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="text-muted-foreground">Only show when</span>
                  <Select
                    value={c.showWhen?.columnKey ?? 'none'}
                    onValueChange={v => {
                      if (v === 'none') { updateColumn(c.key, { showWhen: undefined }); return }
                      const depCol = columns.find(oc => oc.key === v)
                      const defaultEquals = depCol?.type === 'checkbox' ? 'yes' : (depCol?.options?.[0] ?? '')
                      updateColumn(c.key, { showWhen: { columnKey: v, equals: defaultEquals } })
                    }}
                  >
                    <SelectTrigger className="h-6 w-[110px] text-[10.5px]"><SelectValue placeholder="none" /></SelectTrigger>
                    <SelectContent>
                      <SelectItem value="none">— none —</SelectItem>
                      {optionColumns.filter(oc => oc.key !== c.key).map(oc => <SelectItem key={oc.key} value={oc.key}>{oc.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                  {c.showWhen && (() => {
                    const depCol = columns.find(oc => oc.key === c.showWhen!.columnKey)
                    const depOptions = depCol?.type === 'checkbox' ? ['yes', 'no'] : (depCol?.options ?? [])
                    return (
                      <>
                        <span className="text-muted-foreground">=</span>
                        {depOptions.length > 0 ? (
                          <Select value={c.showWhen.equals || undefined} onValueChange={v => updateColumn(c.key, { showWhen: { columnKey: c.showWhen!.columnKey, equals: v } })}>
                            <SelectTrigger className="h-6 w-[100px] text-[10.5px]"><SelectValue placeholder="value" /></SelectTrigger>
                            <SelectContent>
                              {depOptions.map(o => <SelectItem key={o} value={o}>{o}</SelectItem>)}
                            </SelectContent>
                          </Select>
                        ) : (
                          <Input
                            placeholder="value (add options above, or type one here)"
                            value={c.showWhen.equals}
                            onChange={e => updateColumn(c.key, { showWhen: { columnKey: c.showWhen!.columnKey, equals: e.target.value } })}
                            className="h-6 w-[210px] text-[10.5px]"
                          />
                        )}
                      </>
                    )
                  })()}
                </div>
              ) : (
                <p className="text-[10.5px] text-muted-foreground italic">Add a Status, single-choice, or checkbox field to make other fields conditional on it — same as Movies' Rating only showing once Status reaches “Watched.” (Multiple choice fields can't be a dependency — there's no single value to match on.)</p>
              )}
            </div>
          ))}
          <Button variant="outline" size="sm" className="h-7 text-[11px] self-start" onClick={addColumn}>
            <Plus className="h-3.5 w-3.5 mr-1" />Field
          </Button>
        </div>
      )}
    </div>
  )
}

// Bring the user's EXISTING calendar into Daybook (read-only) by pasting its private iCal link.
// Stores the link in settings (syncs across devices); the Calendar page fetches + shows the events.
function CalendarImport({ cloud }: { cloud?: Cloud }) {
  const { state, updateSettings } = useStore()
  const saved = state.settings.calendarImportUrl ?? ''
  const [url, setUrl] = useState(saved)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  if (!cloud) return <p className="text-[12px] text-muted-foreground italic">Sign in to a real account to connect your calendar.</p>
  const connect = async () => {
    const u = url.trim()
    if (!u) return
    setBusy(true); setStatus(null)
    const r = await cloud.importCalendar(u)
    setBusy(false)
    if (r.error) { toast.error(r.error); return }
    updateSettings({ calendarImportUrl: u })
    const n = r.events?.length ?? 0
    setStatus(`Connected — ${n} event${n === 1 ? '' : 's'} found. They now show on your Calendar page.`)
    toast.success('Calendar connected')
  }
  const remove = () => { updateSettings({ calendarImportUrl: undefined }); setUrl(''); setStatus(null); toast('Calendar disconnected') }
  return (
    <div className="grid gap-3">
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[12px] text-muted-foreground leading-relaxed">
        <b className="text-foreground">How it works:</b> paste your calendar’s private <b>iCal (ICS) link</b> and Daybook shows your real events on the Calendar &amp; Today views, next to your tasks. Read-only — Daybook never changes your calendar. (Creating/editing events back in your calendar would need a Google/Outlook sign-in, which we can add later.)
      </div>
      <div className="grid gap-1.5">
        <Label className="text-xs">Your calendar’s secret iCal (ICS) link</Label>
        <div className="flex gap-2">
          <Input placeholder="https://…  (ends in .ics, or a webcal:// link)" value={url} onChange={e => setUrl(e.target.value)} className="h-8 flex-1 text-[12px]" />
          <Button size="sm" className="h-8 shrink-0" disabled={!url.trim() || busy} onClick={connect}>{busy ? 'Checking…' : saved && saved === url.trim() ? 'Re-check' : 'Connect'}</Button>
          {saved && <Button size="sm" variant="ghost" className="h-8 shrink-0 text-muted-foreground" onClick={remove}>Remove</Button>}
        </div>
        {status
          ? <p className="text-[11.5px] text-[hsl(152_42%_32%)]">{status}</p>
          : saved && <p className="text-[11.5px] text-muted-foreground">Connected — your events show on the Calendar page.</p>}
      </div>
      <div className="grid gap-2 text-[12px] text-muted-foreground">
        <div className="text-[11px] uppercase tracking-wide font-semibold text-foreground">Where to find your link</div>
        <div><b className="text-foreground">Google Calendar</b> (on a computer): Settings → under <b>Settings for my calendars</b> pick your calendar → <b>Integrate calendar</b> → copy the <b>Secret address in iCal format</b>.</div>
        <div><b className="text-foreground">Outlook</b>: Settings → Calendar → <b>Shared calendars</b> → under <b>Publish a calendar</b> pick the calendar and <b>Can view all details</b> → Publish → copy the <b>ICS</b> link.</div>
        <div><b className="text-foreground">Apple iCloud</b>: on icloud.com → Calendar → click the share icon next to a calendar → <b>Public Calendar</b> → copy the link.</div>
        <div className="italic">Keep this link private — anyone with it can see that calendar.</div>
      </div>
    </div>
  )
}

// Calendar subscribe feed — create a private link to the calendar-feed Edge Function, show it with
// per-provider subscribe steps, and rotate/turn it off. One-way (Daybook → Google/Outlook/Apple).
function CalendarSync({ cloud }: { cloud?: Cloud }) {
  const { state, updateSettings } = useStore()
  const [copied, setCopied] = useState(false)
  const token = state.settings.calendarFeedToken
  const base = (import.meta.env.VITE_SUPABASE_URL as string | undefined) ?? ''
  const url = token && base ? `${base}/functions/v1/calendar-feed?token=${token}` : ''
  const newToken = () => (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '')
  if (!cloud) return <p className="text-[12px] text-muted-foreground italic">Sign in to a real account to create a calendar link.</p>
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500) } catch { toast('Copy failed — select the link and copy it by hand') } }
  return (
    <div className="grid gap-3">
      <div className="rounded-md border border-border bg-muted/30 px-3 py-2 text-[12px] text-muted-foreground leading-relaxed">
        <b className="text-foreground">How it works:</b> this adds your Daybook tasks (the ones with a date) <b>into</b> your calendar app, so you see tasks and events together. It’s one-way and read-only — it never changes your calendar, and it does <b>not</b> pull your existing calendar events into Daybook.
      </div>
      {!token ? (
        <div>
          <Button size="sm" onClick={() => { updateSettings({ calendarFeedToken: newToken() }); toast.success('Calendar link created — now add it to your calendar below') }}>Create my calendar link</Button>
          <p className="mt-2 text-[12px] text-muted-foreground">Creates a private link to your dated tasks. You add it to your calendar once (steps appear here), and you can turn it off any time.</p>
        </div>
      ) : (
        <>
          <div className="grid gap-1.5">
            <Label className="text-xs">Step 1 — copy your private calendar link</Label>
            <div className="flex gap-2">
              <Input readOnly value={url} onFocus={e => e.currentTarget.select()} className="h-8 text-[12px]" />
              <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={copy}>{copied ? 'Copied' : 'Copy'}</Button>
            </div>
            <p className="text-[11.5px] text-muted-foreground">Keep it private — anyone with this link can see your dated tasks. You can rotate or turn it off below.</p>
          </div>
          <div className="grid gap-2 text-[12px] text-muted-foreground">
            <div className="text-[11px] uppercase tracking-wide font-semibold text-foreground">Step 2 — add it to your calendar (once)</div>
            <div><b className="text-foreground">Google Calendar</b> (on a computer): in the left sidebar, hover <b>Other calendars</b> and click the <b>+</b> → choose <b>From URL</b> → paste the link → <b>Add calendar</b>.</div>
            <div><b className="text-foreground">Outlook</b>: <b>Add calendar</b> → <b>Subscribe from web</b> → paste the link → give it a name → <b>Import</b>.</div>
            <div><b className="text-foreground">Apple — iPhone/iPad</b>: Settings → <b>Calendar</b> → <b>Accounts</b> → <b>Add Account</b> → <b>Other</b> → <b>Add Subscribed Calendar</b> → paste the link.</div>
            <div><b className="text-foreground">Apple — Mac</b>: Calendar app → <b>File</b> → <b>New Calendar Subscription</b> → paste the link.</div>
            <div className="italic">That’s it — your calendar re-checks the link on its own (usually every few hours), so new dated tasks show up automatically. Nothing else to do.</div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="outline" className="h-8" onClick={() => { updateSettings({ calendarFeedToken: newToken() }); toast.success('Link rotated — paste the new one into your calendar') }}>Rotate link</Button>
            <Button size="sm" variant="ghost" className="h-8 text-[hsl(8_60%_41%)] hover:text-[hsl(8_60%_36%)] hover:bg-[hsl(8_60%_41%)]/10" onClick={() => { updateSettings({ calendarFeedToken: undefined }); toast('Calendar link turned off') }}>Turn off</Button>
          </div>
        </>
      )}
    </div>
  )
}

export default function SettingsPage({ cloud }: { cloud?: Cloud }) {
  const {
    state, updateSettings, updateFeatures, updateArea, addArea, addCategory, updateCategory, deleteCategory,
    addAction, updateAction, deleteAction,
    addCollection, updateCollection, addTracker, updateTracker,
    reorderArea, reorderCategory, reorderAction, sortAreasByName, sortCategoriesByName, sortActionsByName,
    addTier, updateTier, deleteTier, reorderTracker, replaceState,
  } = useStore()
  const s = state.settings
  // Backup & restore (Settings → Features & account). Import stages the parsed backup and shows a
  // confirm before it replaces the live workspace, so a mis-picked file can't wipe anything.
  const importFileRef = React.useRef<HTMLInputElement>(null)
  const [pendingImport, setPendingImport] = useState<AppState | null>(null)
  const onPickBackup = async (file: File | undefined) => {
    if (!file) return
    try {
      setPendingImport(parseBackup(await file.text()))
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Couldn’t read that backup file.')
    }
  }
  const [activeCat, setActiveCat] = useState<string>('appearance')
  const [dragTracker, setDragTracker] = useState<string | null>(null)
  const [newArea, setNewArea] = useState('')
  const [newCat, setNewCat] = useState('')
  const [newCatParent, setNewCatParent] = useState('none')
  const [newAction, setNewAction] = useState('')
  const [phone, setPhoneInput] = useState(cloud?.profile.phone ?? '')
  const [telegramId, setTelegramIdInput] = useState(cloud?.profile.telegramChatId ?? '')
  const [slackId, setSlackIdInput] = useState(cloud?.profile.slackUserId ?? '')
  const [botToken, setBotToken] = useState('')
  const [connectingTg, setConnectingTg] = useState(false)
  const [aiProvider, setAiProviderInput] = useState(cloud?.profile.aiProvider ?? 'grok')
  const [aiKey, setAiKeyInput] = useState('')
  const [aiModel, setAiModelInput] = useState(cloud?.profile.aiModel ?? '')
  const [savingAI, setSavingAI] = useState(false)
  const [sendingTest, setSendingTest] = useState<'telegram' | 'slack' | null>(null)
  const [sendingNow, setSendingNow] = useState<string | null>(null) // `${channel}-${kind}`, e.g. "telegram-morning"
  async function sendNow(channel: 'telegram' | 'slack', kind: 'morning' | 'lunch') {
    if (!cloud) return
    setSendingNow(`${channel}-${kind}`)
    const text = kind === 'morning' ? composeMorningBriefText(state) : composeLunchCheckinText(state)
    const err = await cloud.sendTestMessage(channel, text)
    setSendingNow(null)
    if (err) toast.error(err)
    else toast.success(`Sent — check ${channel === 'telegram' ? 'Telegram' : 'Slack'}`)
  }
  const [newCollection, setNewCollection] = useState('')
  const [newTracker, setNewTracker] = useState<Record<string, string>>({}) // per-collection draft name
  const [expandedTracker, setExpandedTracker] = useState<string | null>(null)

  // Everything on this page autosaves as you type (same store as every other page) — this
  // bar is purely a visible confirmation so it's never in doubt, plus a Save button for
  // anyone who wants to explicitly confirm rather than trust the autosave.
  const [savedAt, setSavedAt] = useState<Date>(() => new Date())
  const [saving, setSaving] = useState(false)
  const firstRender = React.useRef(true)
  React.useEffect(() => {
    if (firstRender.current) { firstRender.current = false; return }
    setSaving(true)
    const t = setTimeout(() => { setSaving(false); setSavedAt(new Date()) }, 350)
    return () => clearTimeout(t)
  }, [state])

  // group categories under their top-level parent so sub/secondary levels sit right below it
  const rootIndex = (c: typeof state.categories[number]): number => {
    let cur = c
    while (cur.parentId) {
      const parent = state.categories.find(p => p.id === cur.parentId)
      if (!parent) break
      cur = parent
    }
    return state.categories.indexOf(cur)
  }
  const sortedCategories = state.categories
    .map((c, i) => ({ c, i }))
    .sort((x, y) => {
      const rx = rootIndex(x.c), ry = rootIndex(y.c)
      if (rx !== ry) return rx - ry
      if (x.c.level !== y.c.level) return x.c.level - y.c.level
      return x.i - y.i
    })
    .map(x => x.c)

  const features: { key: keyof typeof s.features; label: string; sub: string }[] = [
    { key: 'whatsapp', label: 'WhatsApp', sub: 'Capture + brief + nudges (Business API / Twilio)' },
    { key: 'emailForward', label: 'Email forwarding', sub: 'Forward or BCC to the capture address' },
    { key: 'gmail', label: 'Gmail', sub: 'Pull contacts, link threads — read-only by default' },
    { key: 'outlook', label: 'Outlook / Office 365', sub: 'Personal and 365 mailboxes' },
    { key: 'calendar', label: 'Calendar', sub: 'Capacity check accounts for meetings' },
    { key: 'sms', label: 'SMS', sub: 'Capture and receive the brief by text' },
    { key: 'slack', label: 'Share to Slack', sub: 'Push tasks to a channel; replies flow back' },
    { key: 'teams', label: 'Share to Teams', sub: 'Hand items to a colleague or chat' },
    { key: 'voiceNotes', label: 'Voice-note transcription', sub: 'Voice messages become text captures' },
    { key: 'collections', label: 'Notes & Collections', sub: 'Custom trackers module — off hides it everywhere' },
    { key: 'morningBrief', label: 'Morning brief', sub: 'The daily push — 30-second read' },
  ]

  return (
    <div className="grid grid-cols-1 gap-4">
      <div className="sticky top-0 z-10 flex items-center justify-between gap-3 border border-border bg-card shadow-sm px-4 py-2 rounded-sm">
        <span className="text-[12px] text-muted-foreground">
          {saving ? 'Saving…' : `Everything on this page autosaves as you type — last saved ${savedAt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
        </span>
        <Button
          size="sm" className="h-7 text-[11.5px] shrink-0"
          onClick={() => {
            setSaving(true)
            setTimeout(() => { setSaving(false); setSavedAt(new Date()); toast.success('All changes saved') }, 300)
          }}
        >
          <Check className="h-3.5 w-3.5 mr-1" />Save
        </Button>
      </div>

      {/* Category tabs — pick a group and see only its settings, instead of one long page. */}
      <div className="sticky top-[52px] z-10 -mx-1 px-1 py-2 bg-[hsl(var(--background)_/_0.92)] backdrop-blur flex flex-wrap gap-1.5">
        {SETTINGS_CATS.map(c => (
          <button
            key={c.id}
            onClick={() => setActiveCat(c.id)}
            style={activeCat === c.id ? { background: SETTINGS_HEAD, borderColor: SETTINGS_HEAD, color: '#fff' } : undefined}
            className={cn(
              'px-3 py-1.5 text-[12.5px] font-medium border rounded-full transition-colors',
              activeCat === c.id
                ? 'shadow-sm'
                : 'bg-card text-foreground/70 border-border hover:bg-muted hover:text-foreground',
            )}
          >
            {c.label}
          </button>
        ))}
      </div>

      <SettingsCatCtx.Provider value={activeCat}>
      {/* Single left-aligned column (capped width) so a tab's sections always start from the left,
          rather than landing in whichever half of the old two-column grid they used to sit in. */}
      <div className="grid grid-cols-1 gap-4 max-w-3xl">
      <div className="grid grid-cols-1 gap-4">
        <Section cat="appearance" title="Appearance" sub="Pick a colour palette and display size for the whole app — takes effect immediately, everywhere.">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
            {THEMES.map(t => {
              const active = s.theme === t.id
              return (
                <button
                  key={t.id}
                  onClick={() => updateSettings({ theme: t.id })}
                  className={cn(
                    'text-left border rounded-sm px-2.5 py-2 transition-colors',
                    active ? 'border-primary ring-1 ring-primary' : 'border-border hover:bg-accent',
                  )}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <span className="flex -space-x-1 shrink-0">
                      {t.swatch.map((c, i) => (
                        <span key={i} className="h-4 w-4 rounded-full border border-black/10" style={{ background: c }} />
                      ))}
                    </span>
                    <span className="text-[12.5px] font-medium flex-1">{t.name}</span>
                    {active && <Check className="h-3.5 w-3.5 shrink-0 text-primary" />}
                  </div>
                  <p className="text-[10.5px] text-muted-foreground leading-snug">{t.blurb}</p>
                </button>
              )
            })}
          </div>

          <div className="border-t border-border pt-3 mt-1 grid grid-cols-1 gap-1.5">
            <Label className="text-xs">Display size</Label>
            <div className="flex flex-wrap gap-1.5">
              {([
                { id: 'normal', label: 'Normal' },
                { id: 'large', label: 'Large' },
                { id: 'larger', label: 'Larger' },
                { id: 'largest', label: 'Largest' },
              ] as const).map(opt => {
                const active = (s.displayScale ?? 'normal') === opt.id
                return (
                  <button
                    key={opt.id}
                    onClick={() => updateSettings({ displayScale: opt.id })}
                    className={cn(
                      'px-3 py-1.5 text-[12.5px] border rounded-sm transition-colors',
                      active ? 'bg-primary text-primary-foreground border-primary' : 'border-border bg-card hover:bg-accent',
                    )}
                  >
                    {opt.label}
                  </button>
                )
              })}
            </div>
            <p className="text-[10.5px] text-muted-foreground">
              Enlarges the whole interface — text, icons and spacing together — for easier reading. Applies everywhere and is saved to your account.
            </p>
          </div>
        </Section>
        <Section cat="tasks" title="Focus areas" sub="Add, rename, colour, retire — archiving preserves all history. Keep to 3–6.">
          {state.areas.map(a => (
            <div key={a.id} className="flex items-center gap-2.5">
              <ReorderArrows onUp={() => reorderArea(a.id, 'up')} onDown={() => reorderArea(a.id, 'down')} />
              <ColorPicker value={a.color} onChange={col => updateArea(a.id, { color: col })} size={12} title={`Colour for ${a.name}`} />
              <Input
                value={a.name}
                onChange={e => updateArea(a.id, { name: e.target.value })}
                className="h-8 flex-1"
              />
              <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground whitespace-nowrap">
                <Switch checked={a.inBrief} onCheckedChange={v => updateArea(a.id, { inBrief: v })} className="scale-75" />brief
              </label>
              <Button variant="outline" size="sm" className="h-8 text-[11px]" onClick={() => { updateArea(a.id, { active: !a.active }); toast(a.active ? `${a.name} archived — history preserved` : `${a.name} restored`) }}>
                {a.active ? 'Archive' : 'Restore'}
              </Button>
            </div>
          ))}
          <div className="flex gap-2">
            <Input placeholder="New area…" value={newArea} onChange={e => setNewArea(e.target.value)} className="h-8" />
            <Button size="sm" className="h-8" onClick={() => { if (newArea.trim()) { addArea(newArea); setNewArea(''); toast.success('Area added') } }}><Plus className="h-3.5 w-3.5" /></Button>
            <Button variant="outline" size="sm" className="h-8 text-[11px] shrink-0" title="Sort alphabetically" onClick={() => { sortAreasByName(); toast.success('Focus areas sorted A–Z') }}><ArrowDownAZ className="h-3.5 w-3.5 mr-1" />Sort A–Z</Button>
          </div>
        </Section>

        <Section cat="tasks" title="Priority scheme" sub="Choose the model that matches how you think about urgency.">
          <div className="flex gap-1.5">
            {([['p', 'P0–P3'], ['hml', 'High / Med / Low'], ['num', '1–5 scale']] as [PriorityScheme, string][]).map(([v, l]) => (
              <button key={v} onClick={() => { updateSettings({ priorityScheme: v }); toast(`Priorities now shown as ${l} everywhere`) }}
                className={cn('px-3 py-1.5 text-[12.5px] border rounded-sm', s.priorityScheme === v ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-accent')}>
                {l}
              </button>
            ))}
          </div>
          <label className="flex items-center gap-2 text-[13px]">
            <Switch checked={s.eisenhower} onCheckedChange={v => updateSettings({ eisenhower: v })} />
            Urgent / important (Eisenhower) matrix grouping
          </label>
        </Section>

        <Section cat="tasks" title="Categories — main / sub / secondary" sub="Rename, retire, or bring back — archiving preserves all history. Cross-cutting labels used on tasks, contacts and vendors; every one is reportable. Tag a category to specific focus areas and it only shows up there — leave it untagged to keep it everywhere.">
          <div className="grid grid-cols-1 gap-2">
            {sortedCategories.map(c => {
              const tagged = c.areaIds ?? []
              const usage = categoryUsage(state, c.id)
              return (
                <div key={c.id} className={cn('grid grid-cols-1 gap-1', c.parentId && 'pl-5')}>
                  <div className="flex items-center gap-2">
                    <ReorderArrows onUp={() => reorderCategory(c.id, 'up')} onDown={() => reorderCategory(c.id, 'down')} />
                    {c.parentId && <span className="text-muted-foreground text-[11px] shrink-0">›</span>}
                    <ColorPicker value={c.color ?? fallbackDot(c.id)} onChange={col => updateCategory(c.id, { color: col })} size={11} title={`Colour for ${c.name}`} />
                    <Input
                      value={c.name}
                      onChange={e => updateCategory(c.id, { name: e.target.value })}
                      className={cn('h-8 flex-1 text-[12.5px]', !c.active && 'opacity-50')}
                    />
                    {usage > 0 && (
                      <span className="text-[10.5px] text-muted-foreground whitespace-nowrap shrink-0" title="In use — archive keeps it out of new work while preserving history">
                        in use ×{usage}
                      </span>
                    )}
                    <Button
                      variant="outline" size="sm" className="h-8 text-[11px] px-2 shrink-0"
                      onClick={() => { updateCategory(c.id, { active: !c.active }); toast(c.active ? `${c.name} archived — history preserved` : `${c.name} restored`) }}
                    >
                      {c.active ? 'Archive' : 'Restore'}
                    </Button>
                    <Button
                      variant="outline" size="sm" className="h-8 text-[11px] px-2 shrink-0 text-destructive hover:text-destructive"
                      onClick={() => {
                        const msg = usage > 0
                          ? `"${c.name}" is still in use ×${usage} (tasks, captures, or subcategories). Deleting it now will leave those pointing at a category that no longer exists — you'll need to manually re-tag them afterward. Delete anyway?`
                          : `Permanently delete "${c.name}"? It's never been used, so there's no history to lose — but this can't be undone.`
                        if (!window.confirm(msg)) return
                        deleteCategory(c.id, usage > 0)
                        toast.success(usage > 0 ? `${c.name} deleted — ${usage} task${usage === 1 ? '' : 's'} left untagged` : `${c.name} deleted`)
                      }}
                    >
                      Delete
                    </Button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1 pl-1">
                    <span className="text-[10.5px] text-muted-foreground mr-0.5">
                      {tagged.length === 0 ? 'Shows under every area —' : 'Shows under:'}
                    </span>
                    {state.areas.filter(a => a.active).map(a => {
                      const on = tagged.includes(a.id)
                      return (
                        <button
                          key={a.id}
                          type="button"
                          onClick={() => {
                            const next = on ? tagged.filter(id => id !== a.id) : [...tagged, a.id]
                            updateCategory(c.id, { areaIds: next })
                          }}
                          className={cn(
                            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] transition-colors',
                            on ? 'border-transparent text-primary-foreground' : 'border-border text-muted-foreground hover:bg-accent',
                          )}
                          style={on ? { background: a.color } : undefined}
                        >
                          <span className="h-1.5 w-1.5 rounded-full shrink-0" style={{ background: on ? 'hsl(0 0% 100% / 0.85)' : a.color }} />
                          {a.name}
                        </button>
                      )
                    })}
                    {tagged.length > 0 && (
                      <button
                        type="button"
                        onClick={() => updateCategory(c.id, { areaIds: [] })}
                        className="text-[10.5px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
                      >
                        clear (show everywhere)
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
          <div className="flex gap-2">
            <Input placeholder="New category…" value={newCat} onChange={e => setNewCat(e.target.value)} className="h-8" />
            <Select value={newCatParent} onValueChange={setNewCatParent}>
              <SelectTrigger className="h-8 w-36 text-[12px]"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Main level</SelectItem>
                {state.categories.filter(c => c.level === 0 && c.active).map(c => <SelectItem key={c.id} value={c.id}>under {c.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button size="sm" className="h-8" onClick={() => {
              if (!newCat.trim()) return
              addCategory({ name: newCat, parentId: newCatParent === 'none' ? undefined : newCatParent, level: newCatParent === 'none' ? 0 : 1 })
              setNewCat(''); toast.success('Category added — now in every dropdown and report')
            }}><Plus className="h-3.5 w-3.5" /></Button>
            <Button variant="outline" size="sm" className="h-8 text-[11px] shrink-0" title="Sort alphabetically (keeps sub-categories under their parent)" onClick={() => { sortCategoriesByName(); toast.success('Categories sorted A–Z') }}><ArrowDownAZ className="h-3.5 w-3.5 mr-1" />Sort A–Z</Button>
          </div>
        </Section>

        <Section cat="tasks" title="Actions" sub="What kind of action a task is — Call, Meeting, Decide, Email… A flat, separate list from Category (the sub-topic under a focus area) and from the task's Type field, which it supplements rather than replaces.">
          <div className="grid grid-cols-1 gap-2">
            {state.actions.map(a => {
              const usage = actionUsage(state, a.id)
              return (
                <div key={a.id} className="flex items-center gap-2">
                  <ReorderArrows onUp={() => reorderAction(a.id, 'up')} onDown={() => reorderAction(a.id, 'down')} />
                  <ColorPicker value={a.color ?? fallbackDot(a.id)} onChange={col => updateAction(a.id, { color: col })} size={11} title={`Colour for ${a.name}`} />
                  <Input
                    value={a.name}
                    onChange={e => updateAction(a.id, { name: e.target.value })}
                    className={cn('h-8 flex-1 text-[12.5px]', !a.active && 'opacity-50')}
                  />
                  {usage > 0 && (
                    <span className="text-[10.5px] text-muted-foreground whitespace-nowrap shrink-0" title="In use — archive keeps it out of new work while preserving history">
                      in use ×{usage}
                    </span>
                  )}
                  <Button
                    variant="outline" size="sm" className="h-8 text-[11px] px-2 shrink-0"
                    onClick={() => { updateAction(a.id, { active: !a.active }); toast(a.active ? `${a.name} archived — history preserved` : `${a.name} restored`) }}
                  >
                    {a.active ? 'Archive' : 'Restore'}
                  </Button>
                  <Button
                    variant="outline" size="sm" className="h-8 text-[11px] px-2 shrink-0 text-destructive hover:text-destructive"
                    onClick={() => {
                      const msg = usage > 0
                        ? `"${a.name}" is still in use ×${usage} (tasks or captures). Deleting it now will leave those pointing at an action that no longer exists — you'll need to manually re-tag them afterward. Delete anyway?`
                        : `Permanently delete "${a.name}"? It's never been used, so there's no history to lose — but this can't be undone.`
                      if (!window.confirm(msg)) return
                      deleteAction(a.id, usage > 0)
                      toast.success(usage > 0 ? `${a.name} deleted — ${usage} task${usage === 1 ? '' : 's'} left untagged` : `${a.name} deleted`)
                    }}
                  >
                    Delete
                  </Button>
                </div>
              )
            })}
          </div>
          <div className="flex gap-2">
            <Input placeholder="New action…" value={newAction} onChange={e => setNewAction(e.target.value)} className="h-8" />
            <Button size="sm" className="h-8" onClick={() => {
              if (!newAction.trim()) return
              addAction({ name: newAction })
              setNewAction(''); toast.success('Action added — now available on tasks')
            }}><Plus className="h-3.5 w-3.5" /></Button>
            <Button variant="outline" size="sm" className="h-8 text-[11px] shrink-0" title="Sort alphabetically" onClick={() => { sortActionsByName(); toast.success('Actions sorted A–Z') }}><ArrowDownAZ className="h-3.5 w-3.5 mr-1" />Sort A–Z</Button>
          </div>
        </Section>

        <Section cat="contacts" title="Relationship tiers" sub="Your own set of relationship tiers — add, rename, recolour, set a contact cadence, or delete. Deleting a tier moves its contacts to the first tier so none are lost. Each contact keeps whichever tier it's on.">
          <div className="grid grid-cols-1 gap-2">
            {resolveTiers(s).map(t => (
              <div key={t.id} className="grid grid-cols-[auto_1fr_auto_auto] items-center gap-2 border border-border rounded-sm px-2.5 py-2 bg-card">
                <ColorPicker value={t.color} onChange={c => updateTier(t.id, { color: c })} />
                <Input
                  value={t.name}
                  className="h-8 text-[13px]"
                  onChange={e => updateTier(t.id, { name: e.target.value })}
                />
                <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground whitespace-nowrap">every
                  <Input type="number" value={t.cadenceDays} className="h-7 w-14 text-[12px]"
                    onChange={e => updateTier(t.id, { cadenceDays: Number(e.target.value) || 1 })} />
                  d</span>
                <button
                  onClick={() => { if (resolveTiers(s).length <= 1) { toast.error('Keep at least one tier'); return } deleteTier(t.id); toast(`“${t.name}” deleted — its contacts moved to ${resolveTiers(s).find(x => x.id !== t.id)?.name}`) }}
                  title="Delete tier"
                  className="h-7 w-7 grid place-items-center rounded-sm text-muted-foreground hover:text-[hsl(8_60%_41%)] hover:bg-[hsl(8_60%_41%_/_0.08)] shrink-0"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
            <button
              onClick={() => addTier('New tier')}
              className="inline-flex items-center gap-1.5 self-start mt-0.5 h-8 px-2.5 text-[12px] border border-dashed border-input rounded-sm text-muted-foreground hover:bg-accent"
            >
              <Plus className="h-3.5 w-3.5" />Add a tier
            </button>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Daily call goal</Label>
              <Input type="number" value={s.callGoal} className="h-8" onChange={e => updateSettings({ callGoal: Number(e.target.value) || 1 })} />
            </div>
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Default follow-up interval (days)</Label>
              <Input type="number" value={s.followUpDays} className="h-8" onChange={e => updateSettings({ followUpDays: Number(e.target.value) || 1 })} />
            </div>
          </div>
        </Section>
      </div>

      <div className="grid grid-cols-1 gap-4">
        <Section cat="features" title="Turn features on and off" sub="The switchboard — off hides its fields and menus everywhere.">
          {features.map(f => (
            <label key={f.key} className="flex items-center gap-3 cursor-pointer">
              <Switch checked={s.features[f.key]} onCheckedChange={v => { updateFeatures({ [f.key]: v }); toast(`${f.label} ${v ? 'on' : 'off — hidden everywhere'}`) }} />
              <span className="text-[13px]">{f.label}<span className="block text-[11px] text-muted-foreground">{f.sub}</span></span>
            </label>
          ))}
        </Section>

        {s.features.collections && (
          <Section cat="collections" title="Notes & Collections — set up your own trackers" sub="Build whatever custom lists you want — movies, subscriptions, vendors to compare — with your own fields on each. Every field you add here shows up automatically in that tracker's table/board/gallery views and its Excel import/export template.">
            <div className="grid grid-cols-1 gap-3">
              {state.collections.map(col => (
                <div key={col.id} className="border border-border rounded-sm">
                  <div className="flex items-center gap-2 px-2.5 py-2 bg-accent/30">
                    <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: col.color }} />
                    <Input
                      value={col.name}
                      onChange={e => updateCollection(col.id, { name: e.target.value })}
                      className={cn('h-7 flex-1 text-[12.5px] bg-background', !col.active && 'opacity-50')}
                    />
                    <Button
                      variant="outline" size="sm" className="h-7 text-[11px] px-2 shrink-0"
                      onClick={() => { updateCollection(col.id, { active: !col.active }); toast(col.active ? `${col.name} archived — history preserved` : `${col.name} restored`) }}
                    >
                      {col.active ? 'Archive' : 'Restore'}
                    </Button>
                  </div>
                  <div className="grid grid-cols-1 gap-1.5 p-2">
                    {state.trackers.filter(t => t.collectionId === col.id).map((trk, i, arr) => (
                      <TrackerSetupRow
                        key={trk.id}
                        tracker={trk}
                        expanded={expandedTracker === trk.id}
                        onToggle={() => setExpandedTracker(x => x === trk.id ? null : trk.id)}
                        onUpdate={patch => updateTracker(trk.id, patch)}
                        onUp={i > 0 ? () => reorderTracker(trk.id, 'up') : undefined}
                        onDown={i < arr.length - 1 ? () => reorderTracker(trk.id, 'down') : undefined}
                        dragging={dragTracker === trk.id}
                        onDragStart={() => setDragTracker(trk.id)}
                        onDragOver={e => { if (dragTracker && dragTracker !== trk.id) e.preventDefault() }}
                        onDrop={e => { e.preventDefault(); if (dragTracker && dragTracker !== trk.id) reorderTracker(dragTracker, { before: trk.id }); setDragTracker(null) }}
                      />
                    ))}
                    <div className="flex gap-2 mt-0.5">
                      <Input
                        placeholder="New tracker…"
                        value={newTracker[col.id] ?? ''}
                        onChange={e => setNewTracker(m => ({ ...m, [col.id]: e.target.value }))}
                        className="h-8 text-[12.5px]"
                      />
                      <Button
                        size="sm" className="h-8 shrink-0"
                        onClick={() => {
                          const name = (newTracker[col.id] ?? '').trim()
                          if (!name) return
                          const trk = addTracker({ name, collectionId: col.id })
                          setNewTracker(m => ({ ...m, [col.id]: '' }))
                          setExpandedTracker(trk.id)
                          toast.success(`${name} added — set up its fields below`)
                        }}
                      >
                        <Plus className="h-3.5 w-3.5 mr-1" />Tracker
                      </Button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
            <div className="flex gap-2">
              <Input placeholder="New collection…" value={newCollection} onChange={e => setNewCollection(e.target.value)} className="h-8" />
              <Button
                size="sm" className="h-8"
                onClick={() => {
                  if (!newCollection.trim()) return
                  addCollection({ name: newCollection.trim() })
                  setNewCollection('')
                  toast.success('Collection added — add a tracker inside it next')
                }}
              >
                <Plus className="h-3.5 w-3.5 mr-1" />Collection
              </Button>
            </div>
          </Section>
        )}

        <Section cat="channels" title="SMS / WhatsApp capture number (advanced)" sub="Optional, shared setup — needs the admin's Twilio number configured. Register your own phone number and a text/WhatsApp from it files into your Inbox. For most people, Telegram is the simpler way to text things in.">
          {cloud ? (
            <>
              <div className="flex gap-2">
                <Input
                  placeholder="+15551234567 (E.164 format)"
                  value={phone}
                  onChange={e => setPhoneInput(e.target.value)}
                  onBlur={async () => {
                    if (phone.trim() === (cloud.profile.phone ?? '')) return
                    const err = await cloud.setPhone(phone)
                    if (err) toast.error(err)
                    else toast.success(phone.trim() ? 'Number saved — texts from it will land in your Inbox' : 'Number removed')
                  }}
                  className="h-8 flex-1"
                />
              </div>
              <p className="text-[11px] text-muted-foreground">
                Include the country code (e.g. +1 for US/Canada). Each person on the account registers their own number here — a message only files into the account whose number sent it.
              </p>
            </>
          ) : (
            <p className="text-[12px] text-muted-foreground italic">Sign in to a real account to register a number.</p>
          )}
        </Section>

        <Section cat="channels" title="Bring your calendar into Daybook" sub="See your existing Google, Outlook or Apple calendar events inside Daybook — paste your calendar's private link. No sign-in, no setup, read-only.">
          <CalendarImport cloud={cloud} />
        </Section>

        <Section cat="channels" title="Show your tasks in your calendar" sub="The other direction — your dated Daybook tasks appear automatically inside the calendar you already use (Google, Outlook or Apple), alongside your normal events. Set it up once; it keeps itself up to date.">
          <CalendarSync cloud={cloud} />
        </Section>

        <Section cat="channels" title="Telegram — connect your own bot" sub="The easy, self-serve way to capture tasks and get your brief — connect your own Telegram bot below, no admin setup needed. (Slack is included here too, as an advanced option.)">
          {cloud ? (
            <div className="grid grid-cols-1 gap-4">
              <div className="grid grid-cols-1 gap-2">
                <Label className="text-xs">Your Telegram bot</Label>
                {cloud.profile.telegramConnected ? (
                  <>
                    <div className="flex items-center gap-2 text-[12.5px]">
                      <span className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(152_40%_92%)] text-[hsl(152_42%_26%)] px-2.5 py-1 font-medium">● Connected{cloud.profile.telegramBotUsername ? ` — ${cloud.profile.telegramBotUsername}` : ''}</span>
                      <Button variant="ghost" size="sm" className="h-7 text-[11px] text-muted-foreground"
                        onClick={async () => { const err = await cloud.disconnectTelegramBot(); if (err) toast.error(err); else toast.success('Telegram disconnected') }}>
                        Disconnect
                      </Button>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">Message your bot once in Telegram (anything — "hi" works) and it'll start filing what you send into your Inbox. The morning brief's ✓ Done / → Tomorrow buttons work there too.</p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" className="h-7 text-[11px]" disabled={sendingTest === 'telegram'}
                        onClick={async () => { setSendingTest('telegram'); const err = await cloud.sendTestMessage('telegram'); setSendingTest(null); if (err) toast.error(err); else toast.success('Sent — check Telegram') }}>
                        {sendingTest === 'telegram' ? 'Sending…' : 'Send test'}
                      </Button>
                      <Button variant="outline" size="sm" className="h-7 text-[11px]" disabled={sendingNow === 'telegram-morning'} onClick={() => sendNow('telegram', 'morning')}>
                        {sendingNow === 'telegram-morning' ? 'Sending…' : "Send today's brief now"}
                      </Button>
                      <Button variant="outline" size="sm" className="h-7 text-[11px]" disabled={sendingNow === 'telegram-lunch'} onClick={() => sendNow('telegram', 'lunch')}>
                        {sendingNow === 'telegram-lunch' ? 'Sending…' : 'Send lunch check-in now'}
                      </Button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex gap-2">
                      <Input placeholder="Paste your bot token (123456789:AA…)" value={botToken} onChange={e => setBotToken(e.target.value)} className="h-8 flex-1" />
                      <Button size="sm" className="h-8 text-[11.5px] shrink-0" disabled={!botToken.trim() || connectingTg}
                        onClick={async () => {
                          setConnectingTg(true); const r = await cloud.connectTelegramBot(botToken); setConnectingTg(false)
                          if (r.error) toast.error(r.error); else { toast.success(`Connected${r.username ? ` — ${r.username}` : ''}`); setBotToken('') }
                        }}>
                        {connectingTg ? 'Connecting…' : 'Connect'}
                      </Button>
                    </div>
                    <ol className="text-[11px] text-muted-foreground leading-relaxed list-decimal pl-4 grid gap-0.5">
                      <li>In Telegram, open <b>@BotFather</b> → send <code>/newbot</code> → choose a name &amp; username.</li>
                      <li>It replies with a <b>token</b> like <code>123456789:AA…</code> — copy the whole thing.</li>
                      <li>Paste it above and press <b>Connect</b>. Daybook wires up the webhook automatically — no further steps.</li>
                      <li>Then message your new bot once to start capturing tasks.</li>
                    </ol>
                  </>
                )}
              </div>
              <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-3">
                <div className="flex items-center gap-2">
                  <Label className="text-xs">Slack member ID</Label>
                  <span className="text-[9px] uppercase tracking-wide font-semibold rounded-full bg-[hsl(40_60%_90%)] text-[hsl(40_60%_32%)] px-1.5 py-px">Advanced</span>
                </div>
                <p className="text-[10.5px] text-muted-foreground">Optional — uses a shared Slack app (admin-configured), so most people should use Telegram above instead.</p>
                <div className="flex gap-2">
                  <Input
                    placeholder="e.g. U012ABCDEF"
                    value={slackId}
                    onChange={e => setSlackIdInput(e.target.value)}
                    onBlur={async () => {
                      if (slackId.trim() === (cloud.profile.slackUserId ?? '')) return
                      const err = await cloud.setSlackUserId(slackId)
                      if (err) toast.error(err)
                      else toast.success(slackId.trim() ? 'Slack connected' : 'Slack disconnected')
                    }}
                    className="h-8 flex-1"
                  />
                  <Button
                    variant="outline" size="sm" className="h-8 text-[11.5px] shrink-0"
                    disabled={!cloud.profile.slackUserId || sendingTest === 'slack'}
                    onClick={async () => {
                      setSendingTest('slack')
                      const err = await cloud.sendTestMessage('slack')
                      setSendingTest(null)
                      if (err) toast.error(err)
                      else toast.success('Sent — check Slack')
                    }}
                  >
                    {sendingTest === 'slack' ? 'Sending…' : 'Send test'}
                  </Button>
                </div>
                <div className="flex gap-2">
                  <Button
                    variant="outline" size="sm" className="h-7 text-[11px] shrink-0"
                    disabled={!cloud.profile.slackUserId || sendingNow === 'slack-morning'}
                    onClick={() => sendNow('slack', 'morning')}
                  >
                    {sendingNow === 'slack-morning' ? 'Sending…' : "Send today's brief now"}
                  </Button>
                  <Button
                    variant="outline" size="sm" className="h-7 text-[11px] shrink-0"
                    disabled={!cloud.profile.slackUserId || sendingNow === 'slack-lunch'}
                    onClick={() => sendNow('slack', 'lunch')}
                  >
                    {sendingNow === 'slack-lunch' ? 'Sending…' : 'Send lunch check-in now'}
                  </Button>
                </div>
                <p className="text-[10.5px] text-muted-foreground leading-relaxed">
                  Find your member ID in Slack under your profile → "More" → "Copy member ID". Setup Daybook still needs from you: create a Slack app at api.slack.com/apps in your workspace, install it, subscribe to the <code>message.im</code> event pointing at the deployed <code>slack-events</code> function, and add its bot token + signing secret as the <code>SLACK_BOT_TOKEN</code> / <code>SLACK_SIGNING_SECRET</code> Edge Function secrets.
                </p>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-relaxed border-t border-dashed border-border pt-2">
                <b>v31:</b> the morning and lunch reminders below now really do push to Telegram/Slack — a scheduled job checks every account every 15 minutes and sends whichever is due, in whichever of Telegram/Slack you've connected above (both, if you've connected both). No separate setup needed beyond connecting your chat ID / member ID above.
              </p>
            </div>
          ) : (
            <p className="text-[12px] text-muted-foreground italic">Sign in to a real account to connect Telegram or Slack.</p>
          )}
        </Section>

        <Section cat="channels" title="AI — bring your own key" sub="Connect your own AI provider so Brainstorm, Analyze and list suggestions run on your key and your bill. Leave it off to use Daybook's built-in AI (included with Pro).">
          {cloud ? (
            <div className="grid grid-cols-1 gap-2 max-w-md">
              {cloud.profile.aiKeySet && (
                <div className="flex items-center gap-2 text-[12.5px]">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[hsl(152_40%_92%)] text-[hsl(152_42%_26%)] px-2.5 py-1 font-medium">● Using your {AI_PROVIDER_LABEL[cloud.profile.aiProvider ?? ''] ?? 'own'} key</span>
                  <Button variant="ghost" size="sm" className="h-7 text-[11px] text-muted-foreground"
                    onClick={async () => { const err = await cloud.clearAIKey(); if (err) toast.error(err); else { toast.success('Reverted to built-in AI'); setAiKeyInput('') } }}>
                    Remove
                  </Button>
                </div>
              )}
              <Label className="text-xs">Provider</Label>
              <Select value={aiProvider} onValueChange={setAiProviderInput}>
                <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="grok">Grok (xAI)</SelectItem>
                  <SelectItem value="openai">OpenAI</SelectItem>
                  <SelectItem value="anthropic">Anthropic (Claude)</SelectItem>
                </SelectContent>
              </Select>
              <Label className="text-xs">API key</Label>
              <Input type="password" placeholder={cloud.profile.aiKeySet ? '•••••••• stored — paste to replace' : 'Paste your API key'} value={aiKey} onChange={e => setAiKeyInput(e.target.value)} className="h-8" />
              <Label className="text-xs">Model <span className="text-muted-foreground font-normal">(optional — blank uses the default)</span></Label>
              <Input placeholder={AI_MODEL_HINT[aiProvider] ?? ''} value={aiModel} onChange={e => setAiModelInput(e.target.value)} className="h-8" />
              <div className="flex gap-2">
                <Button size="sm" className="h-8 text-[11.5px]" disabled={!aiKey.trim() || savingAI}
                  onClick={async () => { setSavingAI(true); const err = await cloud.setAIKey(aiProvider, aiKey, aiModel); setSavingAI(false); if (err) toast.error(err); else { toast.success('AI key saved'); setAiKeyInput('') } }}>
                  {savingAI ? 'Saving…' : cloud.profile.aiKeySet ? 'Update key' : 'Save key'}
                </Button>
              </div>
              <p className="text-[10.5px] text-muted-foreground leading-relaxed">Get a key: Grok → console.x.ai · OpenAI → platform.openai.com · Anthropic → console.anthropic.com. Your key is stored on your profile and used only for your own AI calls. (Web-search features — AI-tool lookup and task research — always use Daybook's built-in AI.)</p>
            </div>
          ) : (
            <p className="text-[12px] text-muted-foreground italic">Sign in to a real account to connect your own AI key.</p>
          )}
        </Section>

        <Section cat="channels" title="Capture commands — what you can text in" sub="Anything you send a capture channel (Telegram, Slack, SMS/WhatsApp) — or type into the in-app quick-capture box — is auto-sorted before it lands in your Inbox, where you confirm or redirect it. These are the shortcuts the router understands. Everything still previews in the Inbox first; nothing files itself blindly.">
          <div className="grid grid-cols-1 gap-3 text-[12.5px]">
            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Start a message with…</div>
              <div className="border border-border rounded-md divide-y divide-border/60 overflow-hidden">
                {[
                  { cmd: 't:', does: 'Force it to a to-do task', eg: 't: renew the car insurance' },
                  { cmd: 'c:', does: 'Log / start a call', eg: 'c: called David re governors' },
                  { cmd: 'i:  /  idea:', does: 'File into your Ideas list', eg: 'idea: build a sukkah shed' },
                  { cmd: 'n:  /  note:', does: 'File into your Notes list', eg: 'note: boiler warranty expires Aug' },
                  { cmd: 'contact:', does: 'Create a new contact (name + phone + email)', eg: 'contact: David Feldman, 07700 900010, david@x.com' },
                  { cmd: '?', does: 'Ask the assistant a question', eg: '? what’s overdue this week' },
                ].map(r => (
                  <div key={r.cmd} className="grid grid-cols-[104px_1fr] gap-2 px-3 py-2 items-start">
                    <code className="text-[11.5px] font-semibold text-[hsl(17_63%_42%)] whitespace-nowrap">{r.cmd}</code>
                    <div>
                      <div>{r.does}</div>
                      <div className="text-[11px] text-muted-foreground mt-0.5">e.g. “{r.eg}”</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div>
              <div className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1.5">Or just write naturally — it recognises…</div>
              <div className="border border-border rounded-md divide-y divide-border/60 overflow-hidden">
                {[
                  { does: 'Add to any of your lists / trackers (by the list’s name)', eg: 'add Dune Part Two to my movies list' },
                  { does: 'A call to someone you already have (matches the contact)', eg: 'call Sarah about the article' },
                  { does: 'Add a new contact', eg: 'add contact Rachel Stern 07700 900022' },
                  { does: 'Urgency & timing → priority + due date', eg: '…today / urgent → P0 · tomorrow · this week' },
                ].map((r, i) => (
                  <div key={i} className="px-3 py-2">
                    <div>{r.does}</div>
                    <div className="text-[11px] text-muted-foreground mt-0.5">e.g. “{r.eg}”</div>
                  </div>
                ))}
              </div>
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed border-t border-dashed border-border pt-2">
              Anything it can’t place confidently still lands in your <b>Inbox</b> as a to-do — and the Inbox’s <b>“File as”</b> picker lets you send it to any list, task or contact by hand. The router is a keyword matcher, so plain, direct wording works best; lists and contacts match by their own names. <b>New commands (like <code>contact:</code>) reach the Telegram/Slack bots only after those functions are redeployed</b> — the in-app quick-capture box picks them up as soon as this version is live.
            </p>
          </div>
        </Section>

        <Section cat="tasks" title="Daily capacity & rebalancing" sub="When a day overflows, the lowest-priority non-time-critical items move to the next open day — and you’re told exactly what shifted.">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Tasks per day before overflow</Label>
              <Input type="number" value={s.dailyCapacity} className="h-8" onChange={e => updateSettings({ dailyCapacity: Number(e.target.value) || 1 })} />
            </div>
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Project stall threshold (days)</Label>
              <Input type="number" value={s.stallDays} className="h-8" onChange={e => updateSettings({ stallDays: Number(e.target.value) || 1 })} />
            </div>
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Active projects per area (WIP guardrail)</Label>
              <Input type="number" value={s.projectWipLimit} className="h-8" onChange={e => updateSettings({ projectWipLimit: Number(e.target.value) || 1 })} />
            </div>
          </div>
        </Section>

        <Section cat="channels" title="Morning brief & nudges" sub="The in-app card below always shows the Channel/Send-time you set here for reference — the actual Telegram/Slack push (see Telegram & Slack above) uses the Morning and Lunch times right below instead, checked against your Timezone.">
          <div className="grid grid-cols-2 gap-3">
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Channel (in-app card only)</Label>
              <Select value={s.briefChannel} onValueChange={v => updateSettings({ briefChannel: v as never })}>
                <SelectTrigger className="h-8"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="whatsapp">WhatsApp</SelectItem>
                  <SelectItem value="telegram">Telegram</SelectItem>
                  <SelectItem value="slack">Slack</SelectItem>
                  <SelectItem value="sms">SMS</SelectItem>
                  <SelectItem value="email">Email</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="grid grid-cols-1 gap-1">
              <Label className="text-xs">Send time (in-app card only)</Label>
              <Input type="time" value={s.briefTime} className="h-8" onChange={e => updateSettings({ briefTime: e.target.value })} />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-3">
            <Label className="text-xs">Your timezone</Label>
            <SearchableSelect
              value={s.timezone}
              onValueChange={v => updateSettings({ timezone: v })}
              options={TIMEZONE_OPTIONS}
              popularCount={TIMEZONE_POPULAR_COUNT}
              placeholder="Select your timezone…"
              searchPlaceholder="Search timezones…"
              className="h-8 w-full"
            />
            <p className="text-[10.5px] text-muted-foreground">
              Pick your IANA timezone — this is what "morning" and "lunch" below actually mean for you, regardless of where the server runs. Type to search; the most common ones are listed first.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <Switch checked={s.features.morningBrief} onCheckedChange={v => updateFeatures({ morningBrief: v })} />
              <span className="text-[12.5px]">Morning to-do push</span>
            </label>
            <Input type="time" value={s.briefTime} className="h-8" disabled={!s.features.morningBrief} onChange={e => updateSettings({ briefTime: e.target.value })} />
            <label className="flex items-center gap-2.5 cursor-pointer">
              <Switch checked={s.features.lunchReminder} onCheckedChange={v => updateFeatures({ lunchReminder: v })} />
              <span className="text-[12.5px]">Lunch reminder push</span>
            </label>
            <Input type="time" value={s.lunchTime} className="h-8" disabled={!s.features.lunchReminder} onChange={e => updateSettings({ lunchTime: e.target.value })} />
          </div>
          <p className="text-[10.5px] text-muted-foreground">
            Both require Telegram or Slack connected above — nothing sends until you've connected at least one.
          </p>
        </Section>

        <Section cat="tasks" title="Quick actions" sub="Pick the one-tap buttons on task and contact rows.">
          {([['done', 'Done / Complete'], ['called', 'Called — needs follow-up'], ['snooze', 'Snooze / defer'], ['reassign', 'Reassign area']] as const).map(([k, l]) => (
            <label key={k} className="flex items-center gap-3 cursor-pointer">
              <Switch checked={s.quickActions[k]} onCheckedChange={v => updateSettings({ quickActions: { ...s.quickActions, [k]: v } })} />
              <span className="text-[13px]">{l}</span>
            </label>
          ))}
        </Section>

        <Section cat="features" title="Daybook Pro" sub="Your plan — a 7-day free trial with everything, then Free (basics) or Pro.">
          <ProSection />
        </Section>

        <Section cat="features" title="Backup & restore your data" sub="Your safety net — download a copy anytime, or restore from one.">
          <p className="text-[12.5px] text-muted-foreground leading-relaxed">
            Export downloads your whole workspace — every task, project, contact and collection — as a
            single file, straight to your device. Keep it somewhere safe; you can restore from it here
            any time. It’s made right in your browser, so nothing is sent anywhere.
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={() => { exportData(state); toast.success('Backup downloaded') }}>
              <Download className="h-3.5 w-3.5 mr-1.5" />Export a backup
            </Button>
            <Button variant="outline" size="sm" onClick={() => importFileRef.current?.click()}>
              <Upload className="h-3.5 w-3.5 mr-1.5" />Restore from a backup…
            </Button>
            <input
              ref={importFileRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={e => { onPickBackup(e.target.files?.[0]); e.target.value = '' }}
            />
          </div>
          {pendingImport && (() => {
            const sum = backupSummary(pendingImport)
            return (
              <div className="rounded-md border border-[hsl(8_60%_41%)]/30 bg-[hsl(8_60%_41%)]/5 px-3 py-2.5 grid gap-2">
                <p className="text-[12.5px] text-foreground/85 leading-relaxed">
                  This backup holds <b>{sum.tasks}</b> tasks, <b>{sum.projects}</b> projects, <b>{sum.people}</b> contacts
                  and <b>{sum.entries}</b> collection entries. Restoring <b>replaces everything currently in your workspace</b> with it.
                </p>
                <div className="flex gap-2">
                  <Button variant="ghost" size="sm" onClick={() => setPendingImport(null)}>Cancel</Button>
                  <Button
                    size="sm"
                    className="bg-[hsl(8_60%_41%)] hover:bg-[hsl(8_60%_36%)] text-[hsl(45_50%_96%)]"
                    onClick={() => { replaceState(pendingImport); setPendingImport(null); toast.success('Workspace restored from your backup') }}
                  >
                    Replace &amp; restore
                  </Button>
                </div>
              </div>
            )
          })()}
        </Section>

        <Section cat="features" title="Multi-user & accounts" sub="Later phase — the data model won’t block it.">
          <p className="text-[12.5px] text-muted-foreground leading-relaxed">
            Sign-up, log-in and password reset · roles (owner / member / view-only) · per-user settings and isolation ·
            a super-admin login that can impersonate for support, with every such action clearly marked in the audit trail.
            Prove the single-user system first; add this layer when you decide to commercialize.
          </p>
        </Section>
      </div>
      </div>
      </SettingsCatCtx.Provider>
    </div>
  )
}

// Daybook Pro — plan status + Free vs Pro feature lists + upgrade. While subscriptions aren't yet
// enforced (pre-store-launch, see entitlements.ts), "Go Pro" is a soft unlock and the Preview row
// lets you see each plan state; both become real purchases/management when billing is wired.
function ProSection() {
  const { state, updateSettings } = useStore()
  const st = planStatus(state)
  const statusLine =
    st.plan === 'pro' ? 'You’re on Daybook Pro — full access.'
    : st.plan === 'trial' ? (st.active ? `Free trial — ${st.trialDaysLeft} day${st.trialDaysLeft === 1 ? '' : 's'} left, full access.` : 'Your free trial has ended — upgrade for AI & integrations.')
    : 'Free plan — basic features.'
  return (
    <div className="grid gap-3">
      <div className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-[13px] font-medium">{statusLine}</div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-md border border-border p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground mb-1.5">Free</div>
          <ul className="grid gap-1 text-[12.5px] text-foreground/90">
            {FREE_FEATURES.map(f => <li key={f} className="flex gap-1.5"><Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-[hsl(152_30%_40%)]" />{f}</li>)}
          </ul>
        </div>
        <div className="rounded-md border border-primary/40 bg-primary/5 p-3">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-primary mb-1.5">Pro · {PRO_PRICE_MONTHLY}/mo</div>
          <ul className="grid gap-1 text-[12.5px] text-foreground/90">
            {PRO_FEATURES.map(f => <li key={f} className="flex gap-1.5"><Check className="h-3.5 w-3.5 mt-0.5 shrink-0 text-primary" />{f}</li>)}
          </ul>
        </div>
      </div>
      {st.plan !== 'pro' ? (
        <Button className="h-9 w-fit" onClick={() => { updateSettings({ plan: 'pro' }); toast.success('You’re on Daybook Pro — billing connects when the app launches on the stores.') }}>
          Go Pro — {PRO_PRICE_MONTHLY}/month
        </Button>
      ) : (
        <p className="text-[12px] text-muted-foreground">Manage or cancel anytime from the App Store / Google Play once the app is published.</p>
      )}
      <p className="text-[11px] text-muted-foreground">New accounts get a 7-day free trial with everything. Billing is handled by the app store at launch — there’s no charge yet.</p>
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        <span>Preview:</span>
        {(['trial', 'free', 'pro'] as const).map(p => (
          <button key={p} type="button" onClick={() => updateSettings(p === 'trial' ? { plan: 'trial', trialStarted: new Date().toISOString().slice(0, 10) } : { plan: p })} className="rounded border border-border px-1.5 py-0.5 capitalize hover:bg-accent">{p}</button>
        ))}
      </div>
    </div>
  )
}
