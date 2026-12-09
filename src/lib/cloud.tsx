import React, { useEffect, useRef, useState } from 'react'
import { Toaster, toast } from 'sonner'
import { supabase } from './supabase'
import { AdminUser, AppState, Entry, Role, Task, Tracker, TrackerColumn, daysSince } from './model'
import { mergeStates, saveWorkspaceState } from './sync'
import { emptyState, seedState } from './seed'
import { migrateProjectMembers } from './projects'

// ---------- Types ----------

export interface CloudProfile {
  id: string
  email: string
  name: string
  role: Role
  isSuperAdmin: boolean
  status: 'active' | 'invited' | 'suspended'
  phone?: string
  telegramChatId?: string
  telegramBotUsername?: string
  telegramConnected?: boolean
  slackUserId?: string
  aiProvider?: string
  aiModel?: string
  aiKeySet?: boolean
}

export interface PortalHandle {
  initial: AppState
  save: (s: AppState) => void
}

/** A read-only event pulled from a user's external calendar (Google/Outlook/Apple) via its iCal link. */
export interface ExternalEvent {
  id: string
  title: string
  start: string // ISO
  end: string   // ISO
  allDay: boolean
  location?: string
}

export interface MovieLookupResult {
  ok?: boolean
  notFound?: boolean
  error?: string
  kind?: 'movie' | 'tv'
  matched?: { title: string; year: string; releaseDate?: string; tmdbId: number }
  providers?: { stream: string[]; ads: string[]; rent: string[]; buy: string[] }
  summary?: string
  link?: string
}

export interface EntrySuggestion {
  title: string
  year: string
  overview: string
  why: string
}
export interface SuggestEntriesResult {
  ok?: boolean
  error?: string
  suggestions?: EntrySuggestion[]
}
// "Recommend an AI tool for this goal" — the user describes what they want to do and gets the best
// tools for it, each flagged if it's already on their list.
export interface AiRecommendation {
  name: string
  what: string
  why: string
  category: string
  url: string
  owned: boolean
}
export interface RecommendAiResult {
  ok?: boolean
  error?: string
  recommendations?: AiRecommendation[]
}

export interface TaskResearchResult {
  ok?: boolean
  error?: string
  text?: string
  sources?: { title: string; url: string }[]
}

export interface AiLookupResult {
  ok?: boolean
  error?: string
  what?: string
  category?: string
  url?: string
}

export interface BrainstormResult {
  ok?: boolean
  error?: string
  ideas?: string[]
}

export interface AnalyzeResult {
  ok?: boolean
  error?: string
  analysis?: string
}

export interface Cloud {
  profile: CloudProfile
  mode: 'real' | 'sample'
  setMode: (m: 'real' | 'sample') => void
  state: AppState
  save: (s: AppState) => void
  saveKey: string // workspace id — remount key
  // Re-read the active workspace's persisted state straight from the database. Used to pull in
  // captures that arrived server-side (Telegram/Slack/SMS webhooks) after this tab loaded, without
  // a full reload. Returns null if unavailable (not signed in / read failed).
  fetchState: () => Promise<AppState | null>
  signOut: () => void
  setPassword: (pw: string) => Promise<string | null>
  setPhone: (phone: string) => Promise<string | null>
  setTelegramChatId: (id: string) => Promise<string | null>
  // Connect/disconnect the user's OWN Telegram bot (token from @BotFather). connect validates the
  // token + auto-sets its webhook server-side (telegram-connect); returns the bot's @username.
  connectTelegramBot: (botToken: string) => Promise<{ username?: string; error?: string }>
  disconnectTelegramBot: () => Promise<string | null>
  setSlackUserId: (id: string) => Promise<string | null>
  // Store/clear the user's own AI provider + key (Grok / OpenAI / Anthropic) so AI features run on it.
  setAIKey: (provider: string, apiKey: string, model?: string) => Promise<string | null>
  clearAIKey: () => Promise<string | null>
  sendTestMessage: (channel: 'telegram' | 'slack', text?: string) => Promise<string | null>
  shareTask: (task: { id: string; title: string; notes?: string; due?: string }) => Promise<{ token?: string; error?: string }>
  shareProject: (projectId: string) => Promise<{ token?: string; error?: string }>
  revokeProjectShare: (token: string) => Promise<string | null>
  // Live "where to watch" lookup (movie/TV trackers) — calls the movie-lookup Edge Function,
  // which returns current US streaming/rent/buy providers from TMDB. Returns a result object,
  // or { error } if the function isn't deployed / the TMDB key isn't set.
  lookupMovie: (title: string, year?: string) => Promise<MovieLookupResult>
  // Personalised "what to add next" for any collection — calls the suggest-entries Edge Function.
  // `kind: 'watch'` uses TMDB recommendations from the titles you already have (same TMDB key as
  // lookupMovie); anything else ('generic') uses an LLM over the list's name/description + items,
  // so books, subscriptions, restaurants and custom trackers get real recommendations too.
  suggestEntries: (payload: {
    titles: { title: string; year?: string; rating?: number }[]
    count?: number
    kind?: 'watch' | 'generic'
    context?: { name?: string; description?: string }
  }) => Promise<SuggestEntriesResult>
  // "Research this for me" on a task — calls the task-research Edge Function, which asks Claude to
  // search the live web and return a practical, actionable answer. Same ANTHROPIC_API_KEY secret as
  // generic suggestEntries. Returns { error } if the function isn't deployed / the key isn't set.
  researchTask: (payload: { query: string; title?: string; notes?: string }) => Promise<TaskResearchResult>
  // "Which AI tool should I use for X?" — describe a goal, get the best-fitting AI tools (same
  // ANTHROPIC_API_KEY secret). Returns { error } if the recommend-ai function isn't deployed.
  recommendAiTools: (payload: { goal: string; categories?: string[]; owned?: string[] }) => Promise<RecommendAiResult>
  // Fill "what it does" + category for an AI Tools entry from its name/URL — calls the ai-lookup
  // Edge Function (same ANTHROPIC_API_KEY). Returns { error } if not deployed / key not set.
  lookupAiTool: (name: string, url: string, categories: string[]) => Promise<AiLookupResult>
  // Expand a project idea into several follow-on ideas — calls the idea-brainstorm Edge Function
  // (same ANTHROPIC_API_KEY). Returns { error } if not deployed / key not set.
  brainstormIdea: (idea: string, context: { project?: string; outcome?: string }) => Promise<BrainstormResult>
  analyzeIdea: (idea: string, context: { project?: string; outcome?: string }) => Promise<AnalyzeResult>
  // Read a user's external calendar (by its iCal link) into Daybook — returns events, never stores or changes the calendar.
  importCalendar: (url: string) => Promise<{ events?: ExternalEvent[]; error?: string }>
  admin: {
    listUsers: () => Promise<AdminUser[]>
    invite: (u: { name: string; email: string; role: Role }) => Promise<string | null>
    setRole: (userId: string, role: Role) => Promise<void>
    setStatus: (userId: string, status: 'active' | 'suspended') => Promise<void>
    openPortal: (userId: string, mode: 'real' | 'sample') => Promise<PortalHandle | null>
    deleteUser: (userId: string) => Promise<string | null>
    resendInvite: (userId: string, u: { name: string; email: string; role: Role }) => Promise<string | null>
  }
}

interface WorkspaceRow { id: string; kind: 'real' | 'sample'; owner_id: string }

// supabase-js wraps ANY non-2xx Edge Function response in a generic "Edge Function returned a
// non-2xx status code" error and hides the response body — so users only ever saw that opaque line.
// The real, actionable message (e.g. "email rate limit exceeded", "already signed in") is in
// error.context (the underlying Response). This digs it out so the UI can show the true reason.
async function readFnError(error: unknown): Promise<string> {
  const ctx = (error as { context?: unknown } | null)?.context
  try {
    if (ctx instanceof Response) {
      const body = await ctx.clone().json().catch(() => null) as { error?: string } | null
      if (body?.error) return body.error
      const text = await ctx.clone().text().catch(() => '')
      if (text) return text.slice(0, 300)
    }
  } catch { /* fall through to the generic message */ }
  return (error as { message?: string } | null)?.message ?? 'Unknown error'
}

// ---------- Persistence helpers ----------

const saveTimers: Record<string, ReturnType<typeof setTimeout>> = {}

/**
 * Per-workspace sync bookkeeping.
 *  - `version`  the row version this client last agreed with the server on
 *  - `base`     the state at that version — the reference point for merging
 *  - `latest`   the most recent state handed to save(), i.e. what's on screen
 *  - `legacy`   true once we've discovered the versioned save isn't available
 *               (migration 0006 not applied), so we stop retrying it
 */
type SyncInfo = {
  version: number | null
  base: AppState | null
  latest: AppState | null
  legacy: boolean
  onRemote?: (next: AppState) => void
}
const sync: Record<string, SyncInfo> = {}

function syncInfo(workspaceId: string): SyncInfo {
  sync[workspaceId] ??= { version: null, base: null, latest: null, legacy: false }
  return sync[workspaceId]
}

/** Called after a successful load so the first save has something to merge against. */
export function noteLoadedState(workspaceId: string, s: AppState, version: number | null) {
  const info = syncInfo(workspaceId)
  info.base = s
  info.latest = s
  info.version = version
}

/** Lets the store receive state that arrived from another device. */
export function onRemoteState(workspaceId: string, fn: (next: AppState) => void): () => void {
  const info = syncInfo(workspaceId)
  info.onRemote = fn
  return () => {
    if (info.onRemote === fn) info.onRemote = undefined
  }
}

let warnedLegacy = false

/**
 * Save with optimistic concurrency.
 *
 * On conflict we do NOT overwrite: we merge our own changes onto whatever the
 * other client saved, hand the result back to the UI, and save that. Up to a
 * few attempts, because a third client could write in between.
 */
// A state with no tasks, projects, people or entries. Used only as a wipe-guard signal below.
function contentCount(s: AppState | null | undefined): number {
  if (!s) return 0
  return (s.tasks?.length ?? 0) + (s.projects?.length ?? 0) + (s.people?.length ?? 0) + (s.entries?.length ?? 0)
}

async function pushState(workspaceId: string, s: AppState, attempt = 0): Promise<void> {
  if (!supabase) return
  const sb = supabase
  const info = syncInfo(workspaceId)

  // WIPE GUARD: never let a structurally-empty state overwrite a row that we last knew held data.
  // This is the last line of defence behind the loader fix — if anything upstream produces an empty
  // state (a bad merge, a load glitch), we refuse to persist it rather than blank the workspace.
  if (contentCount(s) === 0 && contentCount(info.base) > 0) {
    console.error('[Daybook] Blocked a save that would have emptied a workspace with existing data', workspaceId)
    toast.error('Blocked an empty save that would have wiped your data — please reload before making changes.')
    return
  }

  info.latest = s

  // Pre-migration fallback: the old blind upsert. Still lossy — which is the
  // whole reason for migration 0006 — so it warns once rather than silently
  // pretending everything is fine.
  if (info.legacy) {
    const { error } = await sb
      .from('workspace_state')
      .upsert({ workspace_id: workspaceId, data: s as unknown as Record<string, unknown>, updated_at: new Date().toISOString() })
    if (error) toast.error('Cloud save failed — ' + error.message)
    else info.base = s
    return
  }

  const outcome = await saveWorkspaceState(sb as unknown as Parameters<typeof saveWorkspaceState>[0], workspaceId, s, info.version)

  if (outcome.status === 'saved') {
    info.version = outcome.version
    info.base = s
    return
  }

  if (outcome.status === 'unsupported') {
    info.legacy = true
    if (!warnedLegacy) {
      warnedLegacy = true
      toast.warning('Multi-device protection is off', {
        description: 'Run migration 0006 in Supabase so two devices can’t overwrite each other.',
        duration: 10000,
      })
    }
    return pushState(workspaceId, s, attempt)
  }

  if (outcome.status === 'error') {
    toast.error('Cloud save failed — ' + outcome.message)
    return
  }

  // conflict — someone else saved first
  if (attempt >= 3) {
    toast.error('Couldn’t save — too many changes at once', {
      description: 'Your latest edit may not have saved. Reload to see the current version.',
    })
    return
  }

  const merged = mergeStates(info.base, info.latest ?? s, outcome.serverData)
  info.version = outcome.version
  info.base = outcome.serverData
  info.latest = merged
  info.onRemote?.(merged) // put the other device's work on screen straight away
  return pushState(workspaceId, merged, attempt + 1)
}

function debouncedSave(workspaceId: string, s: AppState) {
  if (!supabase) return
  syncInfo(workspaceId).latest = s
  clearTimeout(saveTimers[workspaceId])
  saveTimers[workspaceId] = setTimeout(() => { void pushState(workspaceId, s) }, 800)
}

/**
 * Save RIGHT NOW instead of waiting out the 800ms debounce. Called when the tab is about to be
 * hidden or closed (phone locked, app switched, tab closed) — on mobile the OS can freeze the
 * pending timer, so without this a just-made change would never reach the server and the other
 * device would never see it. Best-effort on a hard close, reliable on backgrounding.
 */
export function flushPendingSave(workspaceId: string) {
  const timer = saveTimers[workspaceId]
  if (!timer) return
  clearTimeout(timer)
  delete saveTimers[workspaceId]
  const s = syncInfo(workspaceId).latest
  if (s) void pushState(workspaceId, s)
}

/**
 * Pull the server's current state and merge it in. Called when a device comes back into focus, so
 * it always shows the latest even if a realtime event was missed while it was hidden/asleep — the
 * safety net that makes "edit on phone, switch to desktop" always current, not just usually.
 */
export async function refreshWorkspace(workspaceId: string): Promise<void> {
  if (!supabase) return
  const info = syncInfo(workspaceId)
  const { data, error } = await supabase.from('workspace_state').select('data, version').eq('workspace_id', workspaceId).maybeSingle()
  if (error || !data?.data) return
  const version = Number((data as { version?: number }).version ?? 0)
  if (info.version !== null && version <= info.version) return // we already have this (or newer)
  const theirs = coerceArrays(data.data as unknown as AppState)
  const merged = coerceArrays(mergeStates(info.base, info.latest ?? theirs, theirs))
  info.version = version
  info.base = theirs
  info.latest = merged
  info.onRemote?.(merged)
}

/**
 * Watch a workspace for changes made anywhere else — another tab, a laptop, a
 * phone, or an Edge Function filing a capture from Telegram — and merge them in
 * as they happen rather than discovering them at save time.
 */
export function subscribeWorkspace(workspaceId: string): () => void {
  if (!supabase) return () => {}
  const sb = supabase
  const info = syncInfo(workspaceId)

  const channel = sb
    .channel(`workspace_state:${workspaceId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'workspace_state', filter: `workspace_id=eq.${workspaceId}` },
      payload => {
        const row = payload.new as { version?: number; data?: unknown } | null
        if (!row?.data) return
        const version = Number(row.version ?? 0)
        if (info.version !== null && version <= info.version) return // our own write echoing back

        // Coerce here too: a shared-link Edge Function write (or any partial server blob) arriving
        // over realtime must not reach the reducers / render with an undefined array.
        const theirs = coerceArrays(row.data as unknown as AppState)
        const merged = coerceArrays(mergeStates(info.base, info.latest ?? theirs, theirs))
        info.version = version
        info.base = theirs
        info.latest = merged
        info.onRemote?.(merged)
      },
    )
    .subscribe()

  return () => { void sb.removeChannel(channel) }
}

// Fields added to Settings after some accounts were already saved to Supabase — a loaded
// blob missing a key would otherwise leave it silently undefined (blank inputs, broken
// comparisons) instead of falling back to a sane default. Extend this whenever Settings grows.
const SETTINGS_BACKFILL: Partial<AppState['settings']> = {
  projectWipLimit: 3, theme: 'sage', timezone: 'Europe/London', lunchTime: '12:30',
}

// Appends any seeded item (by name, case-insensitive) missing from an existing list — used to
// backfill collections/trackers that shipped after some accounts were already saved. Existing
// items are never modified or reordered; a missing name is simply appended once.
function backfillByName<T extends { name: string }>(existing: T[] | undefined, seeded: T[], namesLower: string[]): T[] {
  const list = existing ?? []
  const have = new Set(list.map(x => x.name.toLowerCase()))
  const missing = seeded.filter(s => namesLower.includes(s.name.toLowerCase()) && !have.has(s.name.toLowerCase()))
  return missing.length ? [...list, ...missing] : list
}

// The AI Tools tracker ships with a starter list of the user's tools (seed.ts). backfillByName
// adds the empty tracker to existing accounts; this adds its rows once, only when the tracker is
// present and has no AI rows yet. Only ever appends — never touches the user's other entries.
function backfillAiEntries(entries: Entry[] | undefined, trackers: Tracker[]): Entry[] {
  const list = entries ?? []
  if (!trackers.some(t => t.id === 'trk_ai')) return list
  if (list.some(e => e.trackerId === 'trk_ai')) return list
  return [...list, ...seedState().entries.filter(e => e.trackerId === 'trk_ai')]
}

// Fill AI Tools defaults, once, for any row missing them: "Date added" from the entry's own created
// date, and List = "B – new" (the seeded 205 already carry "A – existing", so only later additions —
// Suggest/Fill/manual before this shipped — get B). Only adds; never changes a value already set.
function fillAiDefaults(entries: Entry[]): Entry[] {
  let changed = false
  const out = entries.map(e => {
    if (e.trackerId !== 'trk_ai') return e
    const patch: Entry['values'] = {}
    if (!String(e.values['added'] ?? '').trim()) patch.added = (e.created || '').slice(0, 10)
    if (!String(e.values['list'] ?? '').trim()) patch.list = 'B – new'
    if (!Object.keys(patch).length) return e
    changed = true
    return { ...e, values: { ...e.values, ...patch } }
  })
  return changed ? out : entries
}

// Every top-level array on AppState. A saved (or server-mutated, e.g. shared-link) blob that is
// missing any one of these — or has it as a non-array — would make the first `state.<field>.filter(…)`
// on load throw "Cannot read properties of undefined (reading 'filter')" and white-screen the whole
// app. coerceArrays guarantees each is at least an empty array, so a malformed blob degrades to
// "that list is empty" instead of a blank page. Strictly safe: a present array is left untouched.
const STATE_ARRAY_KEYS = [
  'areas', 'projects', 'milestones', 'tasks', 'people', 'interactions', 'categories', 'actions',
  'vendors', 'collections', 'trackers', 'entries', 'captures', 'audit', 'adminUsers',
] as const
function coerceArrays(s: AppState): AppState {
  const out = { ...s } as Record<string, unknown>
  for (const k of STATE_ARRAY_KEYS) if (!Array.isArray(out[k])) out[k] = []
  return out as unknown as AppState
}

// Non-destructively bring the standard Notes/Ideas trackers up to date with options and columns
// that shipped after an account's tracker was first created (backfillByName only adds a whole
// missing tracker, never touches an existing one's columns). Only ADDS — never removes an option
// or column the person may have customised. Runs on every load; a no-op once everything's present.
function augmentStandardTrackers(trackers: Tracker[]): Tracker[] {
  const mergeOptions = (col: TrackerColumn, want: string[]): TrackerColumn => {
    const have = col.options ?? []
    const add = want.filter(o => !have.includes(o))
    return add.length ? { ...col, options: [...have, ...add] } : col
  }
  return trackers.map(t => {
    const name = t.name.trim().toLowerCase()
    if (name === 'notes') {
      return { ...t, columns: t.columns.map(c => (c.key === 'tag' && (c.type === 'select' || c.type === 'multiselect'))
        ? mergeOptions(c, ['Personal', 'Work', 'Idea', 'List', 'Reminder', 'Quote', 'Other']) : c) }
    }
    if (name === 'ideas') {
      // add the Category column (once) after Status, and keep Status' own options current
      let columns = t.columns.map(c => (c.key === 'status' && c.type === 'status')
        ? mergeOptions(c, ['New', 'Exploring', 'Parked', 'Acted on']) : c)
      if (!columns.some(c => c.key === 'category')) {
        const catCol: TrackerColumn = { key: 'category', name: 'Category', type: 'select', options: ['Business', 'Community', 'Personal', 'Family', 'Product', 'Other'] }
        const si = columns.findIndex(c => c.key === 'status')
        columns = si >= 0 ? [...columns.slice(0, si + 1), catCol, ...columns.slice(si + 1)] : [...columns, catCol]
      }
      return { ...t, columns }
    }
    if (name === 'ai tools') {
      // Rating + Date added shipped after the AI Tools tracker was first seeded — add each once if
      // missing (sort by best; sort/group by month added). Only adds; never touches other columns.
      const insertAfter = (cols: TrackerColumn[], afterKey: string, col: TrackerColumn) => {
        const i = cols.findIndex(c => c.key === afterKey)
        return i >= 0 ? [...cols.slice(0, i + 1), col, ...cols.slice(i + 1)] : [...cols, col]
      }
      let columns = t.columns
      if (!columns.some(c => c.key === 'added')) columns = insertAfter(columns, 'list', { key: 'added', name: 'Date added', type: 'date' })
      if (!columns.some(c => c.key === 'rating')) columns = insertAfter(columns, 'added', { key: 'rating', name: 'Rating', type: 'rating' })
      return columns === t.columns ? t : { ...t, columns }
    }
    return t
  })
}

// A watch-list (Movies / TV Series / …) needs a Status column *with options* for its board and its
// status filter to work — and the conditional Rating needs a value to switch on. A list the person
// built by hand often has a "Watched" status field with the options never typed in, leaving the
// board blank, the filter empty, and the Edit dropdown showing only "Choose…". This fills sensible
// defaults for exactly that case — a watch-list whose watch-status column has NO options yet — and
// never touches a column that already has its own options. Runs on load; a no-op once set.
const WATCH_STATUS_DEFAULTS = ['Want to watch', 'Watching', 'Watched']
// One-time upgrade (v111): project tasks were separated from the main to-do list — a task filed to
// a project no longer shows on Today / the Tasks list unless it's surfaced (showInTodo). To keep
// that change from silently pulling active work off an existing account's lists, this surfaces the
// project tasks that were actually being worked at upgrade time — in progress, P0/P1, or due within
// the next two weeks (overdue included) — and leaves the backlog (P2/P3, no near due date) in its
// project. Runs once, gated by settings.projectTodoMigratedV111; anything the user later takes off
// the list stays off. Loose tasks and already-surfaced tasks are untouched.
function surfaceActiveProjectTasks(tasks: Task[]): Task[] {
  return tasks.map(t => {
    if (!t.projectId || t.showInTodo) return t
    if (t.status === 'done' || t.status === 'dropped' || t.status === 'inbox') return t
    const active =
      t.status === 'in-progress' ||
      t.priority === 'P0' || t.priority === 'P1' ||
      (!!t.due && daysSince(t.due) >= -14) // overdue (positive) or due within ~2 weeks
    return active ? { ...t, showInTodo: true } : t
  })
}

// One-time upgrade (v114): the app split "projects" into real projects vs. lightweight labels. Many
// pre-existing "projects" were really just task-grouping tags (a name with some tasks, but no goal,
// no phases, no dates, no owner) — those become labels so they drop off the Projects page and their
// tasks return to the to-do list. Anything with real structure stays a project. Runs once, and the
// user can promote/demote afterwards, so a wrong guess is one click to fix.
function classifyProjectKinds(projects: AppState['projects'], milestones: AppState['milestones']): AppState['projects'] {
  const phaseCount = new Map<string, number>()
  for (const m of milestones ?? []) phaseCount.set(m.projectId, (phaseCount.get(m.projectId) ?? 0) + 1)
  return (projects ?? []).map(p => {
    if (p.kind) return p // already classified — never re-touch
    const bare = !p.outcome?.trim() && !p.due && !p.notes?.trim() && !p.ownerPersonId && !(phaseCount.get(p.id) ?? 0)
    return { ...p, kind: bare ? ('label' as const) : ('project' as const) }
  })
}

function normalizeWatchTrackers(trackers: Tracker[]): Tracker[] {
  const isWatchList = (name: string) => /movie|film|tv|show|series|watch|cinema/i.test(name)
  return trackers.map(t => {
    if (!isWatchList(t.name)) return t
    let cols: TrackerColumn[] = t.columns.map(c => ({ ...c }))

    // A watch list is much more useful showing who's in it and when it came out, and the
    // shipped Movies tracker has had both since it was seeded. A list built by hand — or
    // created before those fields existed — has neither, so the cards show a bare title.
    // Add them once, only when genuinely absent, matching by key OR name so a hand-made
    // "Cast" or "Released" column isn't duplicated. Never reorders or edits what's there.
    const hasCol = (key: string, re: RegExp) =>
      cols.some(c => c.key === key || re.test(c.name))
    const titleIndex = Math.max(0, cols.findIndex(c => c.isTitle))
    const additions: TrackerColumn[] = []
    if (!hasCol('starring', /star|cast|actor|lead/i)) {
      additions.push({ key: 'starring', name: 'Starring', type: 'text' })
    }
    if (!hasCol('release', /release|aired|year|premier/i)) {
      additions.push({ key: 'release', name: 'Release date', type: 'date' })
    }
    // When you actually watched it. Defaults to the day you add the entry (see the New-entry dialog)
    // but is fully editable. Matched loosely so a hand-made "Watched on" / "Seen date" isn't doubled.
    if (!hasCol('watched_on', /watch(ed)?\s*(on|date)|date\s*watch|seen\s*(on|date)/i)) {
      additions.push({ key: 'watched_on', name: 'Date watched', type: 'date' })
    }
    if (additions.length) {
      // straight after the title, so they read as part of the entry's identity
      cols = [...cols.slice(0, titleIndex + 1), ...additions, ...cols.slice(titleIndex + 1)]
    }
    // The watch-status column: a status/select field named like Watch / Status / Seen / Progress
    // that has no options defined yet. (A checkbox "Watched" is left alone — it's a different shape.)
    const wc = cols.find(c => (c.type === 'status' || c.type === 'select') && /watch|status|seen|progress/i.test(c.name) && !(c.options?.length))
    if (!wc) return additions.length ? { ...t, columns: cols } : t
    wc.type = 'status' // so the Board view (which groups by a Status column) can render it
    wc.options = [...WATCH_STATUS_DEFAULTS]
    // A dependent column (e.g. Rating "appears when Watched reaches ___") left with a blank target
    // never fires — point it at "Watched" now that the option exists.
    for (const c of cols) {
      if (c.showWhen && c.showWhen.columnKey === wc.key && !c.showWhen.equals) {
        c.showWhen = { ...c.showWhen, equals: 'Watched' }
      }
    }
    return { ...t, columns: cols }
  })
}

async function loadOrSeedState(ws: WorkspaceRow, ownerName: string): Promise<AppState> {
  // `version` is added by migration 0006. Selecting it before that migration is
  // applied would error, so fall back to the data-only select in that case —
  // the app then saves the old (unguarded) way until the migration lands.
  type StateRow = { data?: Record<string, unknown>; version?: number }
  let data: StateRow | null = null
  // `rowExists` is the safety gate: it is true only when a SELECT *succeeded* and returned a row.
  // We must never confuse "the read failed" with "there is no data" — doing so is exactly how real
  // workspaces were getting wiped (a transient read error fell through to the seed/overwrite below).
  let rowExists = false
  const versioned = await supabase!
    .from('workspace_state')
    .select('data, version')
    .eq('workspace_id', ws.id)
    .maybeSingle()
  if (versioned.error) {
    const plain = await supabase!.from('workspace_state').select('data').eq('workspace_id', ws.id).maybeSingle()
    if (plain.error) {
      // Both reads errored. NEVER seed/overwrite on a failed read — that destroys existing data.
      // Surface the error so the app retries/shows a problem instead of silently wiping the row.
      throw new Error(`Could not read workspace ${ws.id}: ${plain.error.message}`)
    }
    data = (plain.data ?? null) as StateRow | null
    rowExists = plain.data != null
  } else {
    data = (versioned.data ?? null) as StateRow | null
    rowExists = versioned.data != null
  }

  // An existing row is NEVER overwritten — even if its `data` is empty or partial. We load whatever
  // is there (coerced to a safe shape) so a momentarily-empty or malformed blob can't trigger a
  // destructive reseed. Only a genuinely-absent row (rowExists === false) is seeded, further below.
  if (rowExists) {
    const loaded = (data?.data ?? {}) as unknown as AppState
    // Run the v111 project-task surfacing once (see surfaceActiveProjectTasks) — before the upgrade
    // this flag is absent, so active project tasks are surfaced so nothing drops off the lists.
    const runProjectTodoMigration = !loaded.settings?.projectTodoMigratedV111
    const runLabelMigration = !loaded.settings?.labelMigratedV114
    const runMemberMigration = !loaded.settings?.projectMembersMigratedV118
    // Order matters: classify labels first (so the member migration skips labels), then seed each
    // real project's own team roster from its legacy People-based owner/assignees.
    let migratedProjects = runLabelMigration ? classifyProjectKinds(loaded.projects, loaded.milestones) : (loaded.projects ?? [])
    let migratedTasks = runProjectTodoMigration ? surfaceActiveProjectTasks(loaded.tasks ?? []) : (loaded.tasks ?? [])
    if (runMemberMigration) {
      const m = migrateProjectMembers(migratedProjects, migratedTasks, loaded.people ?? [])
      migratedProjects = m.projects
      migratedTasks = m.tasks
    }
    const nextTrackers = normalizeWatchTrackers(augmentStandardTrackers(backfillByName(loaded.trackers, seedState().trackers, ['notes', 'ideas', 'dates to remember', 'exercise', 'learning', 'ai tools'])))
    const normalised: AppState = {
      ...loaded,
      tasks: migratedTasks,
      projects: migratedProjects,
      settings: {
        // Base on the FULL seeded defaults, not a hand-maintained subset. A required scalar
        // missing from an older saved blob (e.g. followUpDays, dailyCapacity, callGoal, stallDays)
        // would otherwise be undefined — and `addDays(today(), settings.followUpDays)` with an
        // undefined day count builds an invalid Date and throws in toISOString(), blank-screening
        // the app. seedState() supplies every default; the user's own saved values override them.
        ...seedState().settings,
        ...SETTINGS_BACKFILL,
        ...loaded.settings,
        projectTodoMigratedV111: true,
        labelMigratedV114: true,
        projectMembersMigratedV118: true,
        // `features` is a nested object — the shallow spread above would otherwise let an
        // existing account's saved `features` blob (from before `lunchReminder` existed)
        // silently drop the new key, since object spread doesn't merge nested objects. The
        // field is typed as required, but an old saved blob won't actually have it at runtime —
        // hence the explicit ?? fallback rather than relying on spread order. Seed defaults form
        // the base so no feature flag is ever left undefined either.
        features: { ...seedState().settings.features, ...loaded.settings?.features, lunchReminder: loaded.settings?.features?.lunchReminder ?? true },
      },
      // Actions (Settings > Actions) shipped after some accounts were already saved — a blob
      // saved before then has no `actions` key at all, and every `state.actions.filter(...)`
      // call across the app would throw on undefined. Backfill the standard starter set once;
      // it behaves exactly like a freshly seeded account from here on.
      actions: loaded.actions ?? seedState().actions,
      // Project phases shipped after every existing account was already saved, so
      // their blob has no `milestones` key at all and every `state.milestones.filter(…)`
      // would throw on undefined. Empty, never seeded: an existing project has no
      // phases until its owner adds one, and inventing some would rearrange a plan
      // nobody asked us to touch.
      milestones: loaded.milestones ?? [],
      // Notes (v33) and Ideas trackers shipped after some accounts were already saved — a blob
      // saved before either existed has no matching collection/tracker at all, so the
      // "n:"/"note:"/"i:"/"idea:" capture prefixes would silently do nothing (no tracker to
      // find by name) even though the code fully supports them. Backfill each by name only if
      // it's actually missing — never touches anything the person's already renamed/added.
      collections: backfillByName(loaded.collections, seedState().collections, ['notes', 'ideas', 'dates', 'health', 'learning', 'ai tools']),
      trackers: nextTrackers,
      entries: fillAiDefaults(backfillAiEntries(loaded.entries, nextTrackers)),
    }
    // Record what the server holds, and at which version, so the first save can
    // tell "I changed this" apart from "they changed this" (see lib/sync.ts).
    // The baseline is the *loaded* blob, not the normalised one — the backfills
    // above are local repairs we haven't saved yet, and treating them as the
    // server's own would make every one of them look like a remote change.
    noteLoadedState(ws.id, loaded, data?.version === undefined ? null : Number(data.version))
    return coerceArrays(normalised)
  }
  // Reached only when the row genuinely does not exist (a brand-new workspace). Seed it, but use an
  // insert that DOES NOTHING if a row is already present (ignoreDuplicates) — so even under a race
  // or a stale read this can never overwrite existing data. The seed is only a safe first write.
  const fresh = ws.kind === 'sample' ? seedState() : emptyState(ownerName || 'there')
  await supabase!.from('workspace_state').upsert(
    { workspace_id: ws.id, data: fresh as unknown as Record<string, unknown> },
    { onConflict: 'workspace_id', ignoreDuplicates: true },
  )
  noteLoadedState(ws.id, fresh, null)
  return fresh
}

// ---------- AuthGate ----------

export function AuthGate({ children }: { children: (cloud: Cloud | null) => React.ReactNode }) {
  const [sessionUserId, setSessionUserId] = useState<string | null | undefined>(supabase ? undefined : null)

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data }) => setSessionUserId(data.session?.user.id ?? null))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, session) => {
      setSessionUserId(session?.user.id ?? null)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  if (!supabase) return <>{children(null)}</>
  if (sessionUserId === undefined) return <Splash text="Waking Daybook up…" />
  if (sessionUserId === null) return <LoginScreen />
  return <CloudLoader key={sessionUserId} userId={sessionUserId}>{children}</CloudLoader>
}

function Splash({ text }: { text: string }) {
  return (
    <div className="min-h-screen grid place-items-center bg-background">
      <div className="text-center">
        <div className="font-display-soft text-4xl mb-2">Daybook</div>
        <p className="text-sm text-muted-foreground">{text}</p>
      </div>
    </div>
  )
}

// ---------- Login / sign-up ----------

function LoginScreen() {
  const [mode, setMode] = useState<'login' | 'signup'>('login')
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)

  async function go() {
    if (!supabase) return
    setBusy(true)
    setMsg(null)
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password: pw, options: { data: { name } } })
        if (error) setMsg({ kind: 'err', text: error.message })
        else if (data.session) setMsg({ kind: 'ok', text: 'Account created — taking you in…' })
        else setMsg({ kind: 'ok', text: 'Account created. Check your email for the confirmation link, click it, then sign in here.' })
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password: pw })
        if (error) setMsg({ kind: 'err', text: error.message === 'Invalid login credentials' ? 'Invalid login credentials — check the password, or use “Forgot password”. If you just signed up, confirm your email first.' : error.message })
      }
    } finally {
      setBusy(false)
    }
  }

  async function forgot() {
    if (!supabase || !email) { setMsg({ kind: 'err', text: 'Enter your email above first' }); return }
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
    if (error) setMsg({ kind: 'err', text: error.message })
    else setMsg({ kind: 'ok', text: 'Reset link sent — check your inbox' })
  }

  return (
    <div className="min-h-screen grid place-items-center bg-background px-4">
      <div className="w-full max-w-[380px]">
        <div className="text-center mb-6">
          <div className="font-display-soft text-4xl">Daybook</div>
          <p className="text-[12px] uppercase tracking-[0.2em] text-muted-foreground mt-1.5">Run your life from it</p>
        </div>
        <div className="border border-border bg-card shadow-sm rounded-lg p-5 grid grid-cols-1 gap-3">
          {mode === 'signup' && (
            <input value={name} onChange={e => setName(e.target.value)} placeholder="Your name"
              className="h-10 border border-input bg-background px-3 text-sm rounded-sm outline-none focus:border-primary" />
          )}
          <input value={email} onChange={e => setEmail(e.target.value)} placeholder="Email" type="email"
            className="h-10 border border-input bg-background px-3 text-sm rounded-sm outline-none focus:border-primary" />
          <input value={pw} onChange={e => setPw(e.target.value)} placeholder="Password" type="password"
            onKeyDown={e => e.key === 'Enter' && go()}
            className="h-10 border border-input bg-background px-3 text-sm rounded-sm outline-none focus:border-primary" />
          <button onClick={go} disabled={busy}
            className="h-10 bg-primary text-primary-foreground rounded-sm text-sm font-medium hover:opacity-90 disabled:opacity-50">
            {busy ? 'Working…' : mode === 'login' ? 'Sign in' : 'Create account'}
          </button>
          {msg && (
            <p className={`text-[12.5px] leading-snug border rounded-sm px-3 py-2 ${msg.kind === 'ok'
              ? 'border-[hsl(152_20%_60%)] bg-[hsl(152_25%_38%_/_0.08)] text-[hsl(152_25%_25%)]'
              : 'border-[hsl(8_40%_65%)] bg-[hsl(8_60%_45%_/_0.07)] text-[hsl(8_60%_35%)]'}`}>
              {msg.text}
            </p>
          )}
          <div className="flex justify-between text-[12px] text-muted-foreground">
            <button className="hover:text-foreground" onClick={() => setMode(m => m === 'login' ? 'signup' : 'login')}>
              {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
            </button>
            <button className="hover:text-foreground" onClick={forgot}>Forgot password</button>
          </div>
        </div>
        <p className="text-[11px] text-muted-foreground text-center mt-4">
          Invited by email? Open the invite link, then set your password from the sidebar once you're in.
        </p>
      </div>
      <Toaster position="top-center" />
    </div>
  )
}

// ---------- CloudLoader — profile, workspaces, state ----------

function CloudLoader({ userId, children }: { userId: string; children: (cloud: Cloud | null) => React.ReactNode }) {
  const [profile, setProfile] = useState<CloudProfile | null>(null)
  const [workspaces, setWorkspaces] = useState<WorkspaceRow[]>([])
  const [states, setStates] = useState<Record<string, AppState>>({})
  const [mode, setMode] = useState<'real' | 'sample'>('real')
  const [err, setErr] = useState<string | null>(null)
  const loaded = useRef(false)

  // Watch the workspace that's on screen for changes made anywhere else — the
  // other tab, the laptop, the phone, or an Edge Function filing a capture from
  // Telegram. Without this, the only way you'd learn about someone else's work
  // was by colliding with it.
  const activeWorkspaceId = (workspaces.find(w => w.kind === 'real') ?? workspaces[0])?.id
  useEffect(() => {
    if (!activeWorkspaceId) return
    return subscribeWorkspace(activeWorkspaceId)
  }, [activeWorkspaceId])

  // Keep devices in sync across the switch, not just while both are open: flush any pending save the
  // instant this device is backgrounded/closed (so a just-made change reaches the server before you
  // leave), and re-pull the server's latest whenever it comes back into focus (so it's current even
  // if a realtime event was missed while hidden/asleep). This is what makes "edit on phone, open
  // desktop" always show the latest.
  useEffect(() => {
    if (!activeWorkspaceId) return
    const id = activeWorkspaceId
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushPendingSave(id)
      else { flushPendingSave(id); void refreshWorkspace(id) }
    }
    const onPageHide = () => flushPendingSave(id)
    const onFocus = () => { void refreshWorkspace(id) }
    const onOnline = () => { flushPendingSave(id); void refreshWorkspace(id) }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('focus', onFocus)
    window.addEventListener('online', onOnline)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', onPageHide)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('online', onOnline)
    }
  }, [activeWorkspaceId])

  useEffect(() => {
    if (loaded.current || !supabase) return
    loaded.current = true
    ;(async () => {
      const { data: prof, error: pe } = await supabase!.from('profiles').select('*').eq('id', userId).maybeSingle()
      if (pe || !prof) { setErr(pe?.message ?? 'Profile not found — was the database schema applied?'); return }
      const { data: wss, error: we } = await supabase!.from('workspaces').select('*').eq('owner_id', userId)
      if (we || !wss?.length) { setErr(we?.message ?? 'No workspaces — was the sign-up trigger installed?'); return }
      const p: CloudProfile = {
        id: prof.id, email: prof.email, name: prof.name, role: prof.role, isSuperAdmin: prof.is_super_admin, status: prof.status,
        phone: prof.phone ?? undefined, telegramChatId: prof.telegram_chat_id ?? undefined, slackUserId: prof.slack_user_id ?? undefined,
        telegramBotUsername: prof.telegram_bot_username ?? undefined, telegramConnected: !!prof.telegram_bot_token,
        aiProvider: prof.ai_provider ?? undefined, aiModel: prof.ai_model ?? undefined, aiKeySet: !!prof.ai_api_key,
      }
      // Real-only: the sample/demo workspace is no longer surfaced to users, so we don't even load
      // it (nothing shows it, and loading it would pull the demo data into the session for nothing).
      const realWss = (wss as WorkspaceRow[]).filter(w => w.kind === 'real')
      const toLoad = realWss.length ? realWss : (wss as WorkspaceRow[]).slice(0, 1)
      const loadedStates: Record<string, AppState> = {}
      for (const ws of toLoad) {
        loadedStates[ws.id] = await loadOrSeedState(ws, prof.name)
      }
      setProfile(p)
      setWorkspaces(toLoad)
      setStates(loadedStates)
    })().catch(e => setErr(String(e)))
  }, [userId])

  if (err) {
    return (
      <Splash text={`Something needs attention: ${err}`} />
    )
  }
  if (!profile) return <Splash text="Loading your workspaces…" />
  if (profile.status === 'suspended') {
    return <Splash text="This account is suspended. Contact your administrator." />
  }

  const activeWs = workspaces.find(w => w.kind === 'real') ?? workspaces[0]

  const cloud: Cloud = {
    profile,
    mode,
    setMode,
    state: states[activeWs.id],
    saveKey: activeWs.id,
    save: s => debouncedSave(activeWs.id, s),
    fetchState: async () => {
      if (!supabase) return null
      const { data, error } = await supabase.from('workspace_state').select('data').eq('workspace_id', activeWs.id).maybeSingle()
      if (error || !data?.data) return null
      return data.data as unknown as AppState
    },
    signOut: () => { supabase!.auth.signOut() },
    setPassword: async pw => {
      const { error } = await supabase!.auth.updateUser({ password: pw })
      return error ? error.message : null
    },
    setPhone: async phone => {
      const trimmed = phone.trim()
      const { error } = await supabase!.from('profiles').update({ phone: trimmed || null }).eq('id', profile.id)
      if (error) return error.message
      setProfile(p => p && { ...p, phone: trimmed || undefined })
      return null
    },
    setTelegramChatId: async id => {
      const trimmed = id.trim()
      const { error } = await supabase!.from('profiles').update({ telegram_chat_id: trimmed || null }).eq('id', profile.id)
      if (error) return error.message
      setProfile(p => p && { ...p, telegramChatId: trimmed || undefined })
      return null
    },
    connectTelegramBot: async botToken => {
      const { data, error } = await supabase!.functions.invoke('telegram-connect', { body: { botToken: botToken.trim() } })
      if (error) return { error: error.message }
      if (data?.error) return { error: data.error as string }
      const username = data?.username as string | undefined
      setProfile(p => p && { ...p, telegramConnected: true, telegramBotUsername: username })
      return { username }
    },
    disconnectTelegramBot: async () => {
      const { data, error } = await supabase!.functions.invoke('telegram-connect', { body: { disconnect: true } })
      if (error) return error.message
      if (data?.error) return data.error as string
      setProfile(p => p && { ...p, telegramConnected: false, telegramBotUsername: undefined })
      return null
    },
    setSlackUserId: async id => {
      const trimmed = id.trim()
      const { error } = await supabase!.from('profiles').update({ slack_user_id: trimmed || null }).eq('id', profile.id)
      if (error) return error.message
      setProfile(p => p && { ...p, slackUserId: trimmed || undefined })
      return null
    },
    setAIKey: async (provider, apiKey, model) => {
      const key = apiKey.trim()
      const { error } = await supabase!.from('profiles')
        .update({ ai_provider: provider || null, ai_api_key: key || null, ai_model: model?.trim() || null })
        .eq('id', profile.id)
      if (error) return error.message
      setProfile(p => p && { ...p, aiProvider: provider || undefined, aiModel: model?.trim() || undefined, aiKeySet: !!key })
      return null
    },
    clearAIKey: async () => {
      const { error } = await supabase!.from('profiles').update({ ai_provider: null, ai_api_key: null, ai_model: null }).eq('id', profile.id)
      if (error) return error.message
      setProfile(p => p && { ...p, aiProvider: undefined, aiModel: undefined, aiKeySet: false })
      return null
    },
    // Calls the send-message Edge Function with the caller's own session — the function
    // verifies the JWT belongs to this profile (verify_jwt: true) before sending, and holds
    // the actual bot token / signing secret server-side (Edge Function secrets), never in
    // client code. `text` defaults to a generic connectivity check (Settings > "Send test");
    // Settings > "Send now" passes the real composed brief/check-in text instead, so a
    // person can trigger today's push on demand rather than waiting for the scheduled time.
    sendTestMessage: async (channel, text) => {
      const { data, error } = await supabase!.functions.invoke('send-message', {
        body: { channel, text: text ?? 'Test message from Daybook — if you can read this, the connection works.' },
      })
      if (error) return error.message
      if (data?.error) return data.error as string
      return null
    },
    // "Share a task with someone to do, and get it back from them" (task detail > Share). Snap-
    // shots the task into a `task_shares` row via the shared-task Edge Function and returns a
    // token to build a public, no-login link from — see shared-task/index.ts for the full flow.
    shareTask: async task => {
      const { data, error } = await supabase!.functions.invoke('shared-task', {
        body: { action: 'create', workspaceId: activeWs.id, taskId: task.id, title: task.title, notes: task.notes, due: task.due },
      })
      if (error) return { error: error.message }
      if (data?.error) return { error: data.error as string }
      return { token: data.token as string }
    },
    // Mint (or reuse) a public, no-login link for a whole project — Phase 1 of inviting someone who
    // doesn't have Daybook. See supabase/functions/shared-project.
    shareProject: async projectId => {
      const { data, error } = await supabase!.functions.invoke('shared-project', {
        body: { action: 'create', workspaceId: activeWs.id, projectId },
      })
      if (error) return { error: error.message }
      if (data?.error) return { error: data.error as string }
      return { token: data.token as string }
    },
    revokeProjectShare: async token => {
      const { error } = await supabase!.functions.invoke('shared-project', {
        body: { action: 'revoke', workspaceId: activeWs.id, token },
      })
      return error ? error.message : null
    },
    lookupMovie: async (title, year) => {
      const { data, error } = await supabase!.functions.invoke('movie-lookup', { body: { title, year } })
      if (error) return { error: error.message }
      return (data ?? { error: 'No response' }) as MovieLookupResult
    },
    suggestEntries: async (payload) => {
      const { data, error } = await supabase!.functions.invoke('suggest-entries', { body: payload })
      if (error) return { error: error.message }
      return (data ?? { error: 'No response' }) as SuggestEntriesResult
    },
    researchTask: async (payload) => {
      const { data, error } = await supabase!.functions.invoke('task-research', { body: payload })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as TaskResearchResult
    },
    recommendAiTools: async (payload) => {
      const { data, error } = await supabase!.functions.invoke('recommend-ai', { body: payload })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as RecommendAiResult
    },
    lookupAiTool: async (name, url, categories) => {
      const { data, error } = await supabase!.functions.invoke('ai-lookup', { body: { name, url, categories } })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as AiLookupResult
    },
    brainstormIdea: async (idea, context) => {
      const { data, error } = await supabase!.functions.invoke('idea-brainstorm', { body: { idea, project: context.project, outcome: context.outcome } })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as BrainstormResult
    },
    analyzeIdea: async (idea, context) => {
      const { data, error } = await supabase!.functions.invoke('idea-analyze', { body: { idea, project: context.project, outcome: context.outcome } })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as AnalyzeResult
    },
    importCalendar: async url => {
      const { data, error } = await supabase!.functions.invoke('calendar-import', { body: { url } })
      if (error) return { error: await readFnError(error) }
      return (data ?? { error: 'No response' }) as { events?: ExternalEvent[]; error?: string }
    },
    admin: {
      async listUsers() {
        const { data, error } = await supabase!.from('profiles').select('*').order('created_at')
        if (error) { toast.error(error.message); return [] }
        return (data ?? []).map(u => ({
          id: u.id, name: u.name || u.email, email: u.email, role: u.role as Role,
          status: u.status, lastActive: (u.created_at ?? '').slice(0, 10),
          hasSample: true, hasReal: true, isSuperAdmin: u.is_super_admin,
        }))
      },
      async invite(u) {
        const { data, error } = await supabase!.functions.invoke('invite-user', { body: u })
        if (error) return await readFnError(error)
        if (data?.error) return String(data.error)
        return null
      },
      async setRole(uid, role) {
        const { error } = await supabase!.from('profiles').update({ role }).eq('id', uid)
        if (error) toast.error(error.message)
      },
      async setStatus(uid, status) {
        const { error } = await supabase!.from('profiles').update({ status }).eq('id', uid)
        if (error) toast.error(error.message)
      },
      async openPortal(uid, m) {
        const { data: wss, error } = await supabase!.from('workspaces').select('*').eq('owner_id', uid).eq('kind', m)
        if (error || !wss?.length) { toast.error(error?.message ?? 'No such workspace'); return null }
        const ws = wss[0] as WorkspaceRow
        const { data: prof } = await supabase!.from('profiles').select('name,email').eq('id', uid).maybeSingle()
        const initial = await loadOrSeedState(ws, prof?.name ?? '')
        return { initial, save: s => debouncedSave(ws.id, s) }
      },
      async deleteUser(userId) {
        const { data, error } = await supabase!.functions.invoke('manage-user', { body: { action: 'delete', userId } })
        if (error) return await readFnError(error)
        if (data?.error) return String(data.error)
        return null
      },
      async resendInvite(userId, u) {
        const { data, error } = await supabase!.functions.invoke('manage-user', { body: { action: 'resend', userId, ...u } })
        if (error) return await readFnError(error)
        if (data?.error) return String(data.error)
        return null
      },
    },
  }

  return <>{children(cloud)}</>
}

// ---------- Cloud context ----------
// AuthGate hands `cloud` to the app via a render-prop (see App.tsx), which is fine at the
// root but would mean prop-drilling `cloud` through every page and dialog that needs it —
// e.g. task attachments, which need cloud.profile.id + the active workspace id to build a
// storage path, but render deep inside TasksPage/Dashboard/ProjectsPage. This context lets
// any component reach it directly with `useCloud()` instead.
const CloudContext = React.createContext<Cloud | null>(null)
export function CloudProvider({ cloud, children }: { cloud: Cloud | null; children: React.ReactNode }) {
  return <CloudContext.Provider value={cloud}>{children}</CloudContext.Provider>
}
export function useCloud(): Cloud | null {
  return React.useContext(CloudContext)
}
