// ---------- Core data model (Section 3 of the spec) ----------

export type Priority = 'P0' | 'P1' | 'P2' | 'P3'
export type TaskStatus = 'inbox' | 'next' | 'in-progress' | 'waiting' | 'done' | 'dropped'
export type TaskType = 'todo' | 'call' | 'followup'
// A tier is now just a string id, so users can add/rename/delete their own. The four built-ins
// (inner/active/network/dormant) remain the defaults every account starts with; a contact's
// `tier` holds whichever tier id it belongs to.
export type Tier = string
export interface TierDef { id: string; name: string; color: string; cadenceDays: number }
export type Channel = 'call' | 'whatsapp' | 'email' | 'in-person'
export type Sentiment = 'positive' | 'neutral' | 'needs-attention'
export type Source = 'whatsapp' | 'sms' | 'email' | 'voice' | 'manual'

export interface Area {
  id: string
  name: string
  description: string
  color: string // hsl string
  sort: number
  active: boolean
  inBrief: boolean
  reviewDay: string
}

// A quick brainstorm jotting on a project — captured before committing to a task. Promote to a task
// when you decide to do it, or just leave it here. Lives on the project, separate from its tasks.
export interface ProjectIdea {
  id: string
  text: string
  created: string
  // Brainstormed follow-ons point at the idea they were expanded from, so they nest under it and
  // ride along as sub-items when the parent is promoted to a task.
  parentId?: string
}

export interface Project {
  id: string
  areaId: string
  name: string
  // Two-tier model. A real **project** is a deliberate initiative (a goal, phases, a timeline) and
  // is what the Projects page shows; a **label** is a lightweight tag that only groups tasks and
  // never appears on the Projects page. Absent = 'project' (back-compat). Crucially, a task filed to
  // a *label* stays on the to-do list (a label is just grouping), while a task filed to a real
  // *project* comes off the to-do list unless surfaced (showInTodo).
  kind?: 'project' | 'label'
  outcome: string
  status: 'active' | 'on-hold' | 'done' | 'archived'
  priority: Priority
  due?: string // ISO date — the target finish date
  // Optional project start date (ISO). Used by the Projects timeline/Gantt to place the project and
  // its phases on a scale; absent projects start at their earliest task/milestone date.
  start?: string
  // The project's own team (v118). These are **project users set up under the project itself** — a
  // roster you build right on the project, deliberately separate from the global People/contacts
  // list (which is a personal relationship book, not a list of who works on a project). Only these
  // are offered when assigning a task on this project, so the assignee picker is short and relevant.
  members?: ProjectMember[]
  // The accountable project member (a ProjectMember id — see `members`). Replaces the old
  // ownerPersonId for real projects; kept distinct from per-task assignees.
  ownerMemberId?: string
  // ---- Legacy (pre-v118) ----
  // Old owner/team model that referenced global People contacts. Retained only so the one-time
  // v118 migration can seed `members` from what an existing account already had; the UI no longer
  // reads or writes these. See migrateProjectMembers().
  ownerPersonId?: string
  memberPersonIds?: string[]
  // Files attached to the project itself — contracts, briefs, plans, images, PDFs, anything. Same
  // storage + shape as a task's attachments (see TaskAttachment), just filed under the project. Shown
  // on the project's Documents tab.
  documents?: TaskAttachment[]
  // A public, no-login share link for this project (Overview/header → Share). `token` builds the URL
  // /share/project/<token>; the shared-project Edge Function serves a read-only view of just this
  // project. Absent = never shared; revoke clears it.
  share?: { token: string; createdAt: string }
  // Brainstorm jottings for this project (see ProjectIdea). Promote to tasks or leave as ideas.
  ideas?: ProjectIdea[]
  notes?: string
  lastActivity: string // ISO date, for stall detection
}

/**
 * A **project user** — someone on a single project's team, set up under the project itself. This is
 * intentionally NOT a People/contacts record: a project's team is the handful of people doing the
 * work, defined right there on the project, so assigning a task offers a short list instead of the
 * whole address book. Lightweight by design — a name, and optionally an email and a role.
 */
export interface ProjectMember {
  id: string
  name: string
  email?: string
  role?: string
}

/**
 * A phase of a project — the level between "project" and "task".
 *
 * Areas hold projects and projects hold tasks, which is enough for a project you
 * can hold in your head. It isn't enough for a build with a sequence: a long
 * project reads as one undifferentiated list of forty things, with no way to see
 * that Foundation is finished and Platform hasn't started.
 *
 * A milestone is deliberately thin — a name, an optional subtitle for the
 * calendar framing ("Phase 1 · Weeks 1–3"), an order and an optional date. It
 * owns no tasks of its own; tasks point at it. That means a phase can be
 * renamed, reordered or deleted without touching the work underneath, and a
 * project with no phases behaves exactly as it always did.
 */
export interface Milestone {
  id: string
  projectId: string
  name: string
  /** free text under the name — "Phase 1 · Weeks 1–3", "blocked on funding" */
  detail?: string
  sort: number
  due?: string
  status: 'open' | 'done'
}

export interface TaskAttachment {
  id: string
  name: string
  path: string // storage object path: {ownerId}/{workspaceId}/{taskId}/{fileId}-{filename}
  size: number
  type: string // MIME type
  uploadedAt: string
}

export interface Task {
  id: string
  title: string
  type: TaskType
  areaId?: string
  projectId?: string
  /** which phase of the project this sits in. Undefined = filed to the project but no phase yet. */
  milestoneId?: string
  /**
   * A task filed to a project (has a `projectId`) lives inside that project and is kept OFF the
   * main to-do surfaces — Today, the Tasks list, the phone's "Now" — so project work doesn't drown
   * the day-to-day list. Set this true to also surface it on the to-do list: it stays part of the
   * project, just pinned to the top-level list as something to act on now. Loose tasks (no
   * projectId) are always on the to-do list and ignore this flag.
   */
  showInTodo?: boolean
  parentId?: string
  // Who on the project's team owns this task (a ProjectMember id — see Project.members). This is the
  // project-scoped assignee, set on the board's "Assign…" column; it draws only from the project's
  // own users, never the global contacts list. Distinct from `personId`, which links an optional
  // personal *contact* (for calls/follow-ups) and is unrelated to project team assignment.
  assigneeMemberId?: string
  /**
   * Other tasks that have to finish first. This is a real dependency between two
   * pieces of work — distinct from `waitingOn`, which is free text for waiting on
   * a *person* ("waiting on Malka's numbers"). A task whose blockers are all done
   * stops showing as blocked on its own; nothing is enforced, because a plan that
   * refuses to let you work out of order is a plan people work around.
   */
  blockedBy?: string[]
  // Primary linked contact (legacy single-contact field; kept as contacts[0] for back-compat so the
  // People page, digest and callbacks that read personId keep working).
  personId?: string
  // Multiple contacts on a task, each with what you need from that person ("Mrs Cohen: confirm the
  // coach"). personId mirrors contacts[0].personId. Absent on older tasks → treat personId as the
  // single contact.
  contacts?: { personId: string; ask?: string }[]
  vendorId?: string
  categoryIds: string[]
  actionIds?: string[]
  priority: Priority
  status: TaskStatus
  due?: string
  followUp?: string
  source: Source
  notes?: string
  // Rough time this task is expected to take, in minutes — used for planning/reporting and as the
  // block length on the Calendar's Day timeline.
  estMinutes?: number
  // Start time on its due date, "HH:MM" (24h). When set (with a due date), the task shows as a
  // time block on the Calendar Day view; est minutes give it its height.
  startTime?: string
  callAbout?: string
  waitingOn?: string
  waitingSince?: string
  attachments?: TaskAttachment[]
  // Actionable notes/ideas jotted on the task (distinct from the audit "noted" log and the standing
  // `notes` text). Each can be kept as an idea or promoted to a subtask. Reuses ProjectIdea.
  ideas?: ProjectIdea[]
  created: string
  completedAt?: string
  droppedReason?: string
  // "Share a task with someone to do, and get it back from them" — a public, no-login link
  // (see the `shared-task` Edge Function and `task_shares` table). `token` is the URL slug;
  // status flips to 'done' the moment the recipient clicks "Mark as done" on their end, which
  // is also what sets the task's own `status`/`completedAt` — this field just remembers it
  // came back via a shared link rather than Craig checking it off himself.
  // `sharedWith` is who you handed it to. Without it a share was anonymous: the task showed
  // "shared, pending" with no record of who owed you the answer, which made chasing it
  // impossible. `sharedPersonId` links it to a contact when they're already in People.
  shared?: {
    token: string
    status: 'pending' | 'done'
    createdAt: string
    respondedAt?: string
    sharedWith?: string
    sharedPersonId?: string
  }
}

export interface Person {
  id: string
  name: string
  phone?: string
  email?: string
  tier: Tier
  how: string
  topics: string
  cadenceDays?: number // overrides tier default
  lastContact?: string
  vip: boolean
  flaggedForCall: boolean
  notes?: string
  // Birthday (YYYY-MM-DD). Editable on the contact card; setting it mirrors a recurring
  // "Birthday" entry into the Dates to Remember tracker (see `setBirthday` in the store) so it
  // surfaces in Upcoming dates without double entry. Clearing it removes that mirrored entry.
  birthday?: string
}

export interface Interaction {
  id: string
  date: string
  personId: string
  channel: Channel
  purpose: string
  outcome: string
  sentiment: Sentiment
  followUpDate?: string
}

export interface Category {
  id: string
  name: string
  parentId?: string
  level: 0 | 1 | 2
  color?: string
  active: boolean
  // Which focus areas this category is relevant to. Empty/undefined = shows under every
  // area (the old, pre-this-feature behavior) — tag it to specific areas to narrow it down.
  areaIds?: string[]
}

// An Action tags *what kind of action* a task is (Call, Meeting, Decide, Email, ...) —
// a flat, non-hierarchical list, separate from Category (which tags the sub-topic/area of
// a task, e.g. Money, Home, Events). Supplements the existing Task.type field rather than
// replacing it: type still drives call-list/follow-up behavior, actionIds is a free-form
// tag a task can optionally carry in addition.
export interface Action {
  id: string
  name: string
  color?: string
  active: boolean
}

export interface Vendor {
  id: string
  name: string
  category: string
  phone?: string
  email?: string
  notes?: string
  rating?: number
}

// ---------- Notes & Collections (Section 7) ----------

export type ColumnType =
  | 'text' | 'longtext' | 'number' | 'currency' | 'date'
  | 'select' | 'multiselect' | 'checkbox' | 'rating' | 'url' | 'status'

export interface TrackerColumn {
  key: string
  name: string
  type: ColumnType
  options?: string[] // for select / multiselect / status stages
  isTitle?: boolean
  required?: boolean
  showWhen?: { columnKey: string; equals: string } // conditional column
}

export interface Collection {
  id: string
  name: string
  description: string
  color: string
  active: boolean
}

export interface Tracker {
  id: string
  collectionId: string
  name: string
  description: string
  columns: TrackerColumn[]
  defaultView: 'table' | 'board' | 'gallery'
  active: boolean
}

export interface Entry {
  id: string
  trackerId: string
  values: Record<string, string | number | boolean | string[]>
  created: string
}

// ---------- Capture inbox ----------

export interface Capture {
  id: string
  text: string
  source: Source
  created: string
  proposal: RoutingProposal
  status: 'pending' | 'accepted' | 'dismissed'
}

export interface RoutingProposal {
  kind: 'task' | 'call' | 'idea' | 'note' | 'entry' | 'question' | 'contact'
  taskType: TaskType
  areaId?: string
  projectId?: string
  personId?: string
  trackerId?: string
  categoryIds?: string[]
  actionIds?: string[]
  priority: Priority
  due?: string
  title: string
  explanation: string
  // For kind 'contact' only — the parsed phone/email so accepting the capture creates a real
  // Person with those details filled in (see acceptCapture). Title holds the contact's name.
  contactPhone?: string
  contactEmail?: string
}

// ---------- Audit trail ----------

export interface AuditEvent {
  id: string
  ts: string
  user: string
  action: string
  entity: string
  entityId: string
  detail: string
}

// ---------- Multi-user / admin (Section 16) ----------

export type Role = 'owner' | 'member' | 'view-only'

export interface AdminUser {
  id: string
  name: string
  email: string
  role: Role
  status: 'active' | 'invited' | 'suspended'
  lastActive?: string
  hasSample: boolean
  hasReal: boolean
  isSuperAdmin?: boolean
}

// ---------- Settings ----------

export type PriorityScheme = 'p' | 'hml' | 'num'

// Color palette for the whole app — a plain CSS custom-property swap (see src/lib/themes.ts
// and the [data-theme] blocks in index.css), not a per-page setting, so every screen and
// component picks it up for free.
export type ThemeId = 'linen' | 'sage' | 'clay' | 'ocean' | 'plum' | 'slate' | 'ink' | 'burgundy' | 'forest' | 'brass' | 'snow' | 'indigo' | 'teal'

export interface Settings {
  theme: ThemeId
  priorityScheme: PriorityScheme
  // How the Tasks page lists items: 'card' = the roomy stacked rows, 'table' = the concise
  // column layout (Task · Area · Category · Priority · Status · Due) with sortable, filterable
  // headers. Absent = 'table' (the default the UI falls back to). Applies to every list-style
  // view (Today, This Week, Waiting, Someday, Everything, Accomplished, By Area, By Day).
  taskViewMode?: 'card' | 'table'
  eisenhower: boolean
  dailyCapacity: number
  callGoal: number
  followUpDays: number
  briefChannel: 'whatsapp' | 'email' | 'telegram' | 'slack' | 'sms'
  briefTime: string
  // IANA timezone (e.g. "Europe/London") the scheduled Telegram/Slack morning & lunch pushes
  // use to work out "what time is it for this person" — separate from briefChannel/briefTime
  // above, which only ever drove the in-app Morning Brief card, not a real push.
  timezone: string
  lunchTime: string
  // Last date (YYYY-MM-DD, in `timezone`) each scheduled push actually sent — lets the
  // send-scheduled-digest Edge Function avoid double-sending if its cron tick lands more than
  // once inside the same send window. Set by that function, not the client.
  lastMorningPushSent?: string
  lastLunchPushSent?: string
  // One-time migration marker (v111). When project tasks were separated from the main to-do list,
  // this guards a run-once pass that surfaced the then-active project tasks (showInTodo) so nothing
  // vanished on upgrade. Set true after it runs; absent/false on a blob saved before the upgrade.
  projectTodoMigratedV111?: boolean
  // One-time migration marker (v114): guards the pass that classified pre-existing projects as real
  // projects vs. lightweight labels (bare task-groupings became labels). Set true after it runs.
  labelMigratedV114?: boolean
  // One-time migration marker (v118): guards the pass that seeds each real project's own `members`
  // roster from its legacy People-based owner/team/assignees, so project assignment stops drawing
  // from the global contacts list without losing existing assignments. Set true after it runs.
  projectMembersMigratedV118?: boolean
  stallDays: number
  projectWipLimit: number
  tierCadence: Record<Tier, number>
  // Legacy per-tier label overrides (pre-editable-tiers). Still honoured when building the default
  // tier list, but superseded by `tiers` below once the user customises.
  tierLabels?: Partial<Record<Tier, string>>
  // The user's editable list of relationship tiers (add / rename / recolour / delete). When set,
  // it's the source of truth; when absent, the four built-ins are used. See resolveTiers().
  tiers?: TierDef[]
  quickActions: { done: boolean; called: boolean; snooze: boolean; reassign: boolean }
  // Collection suggestions you've dismissed ("Ignore") — keyed "<trackerId>::<normalized title>"
  // so an ignored recommendation never comes back on that list. Optional/backfilled to [].
  dismissedSuggestions?: string[]
  // A random token that powers the public calendar subscribe feed (calendar-feed Edge Function).
  // Set when the user creates the link in Settings → Calendar sync; cleared to turn it off.
  calendarFeedToken?: string
  // The user's own calendar's private iCal (ICS) link, pasted in Settings — read-only import of
  // their existing Google/Outlook/Apple calendar events INTO Daybook (calendar-import function).
  calendarImportUrl?: string
  // Subscription plan. 'trial' = 7-day full-access trial (see trialStarted); 'free' = basic only;
  // 'pro' = $4.99/mo, everything. Undefined on older accounts (grandfathered to full access).
  plan?: 'trial' | 'free' | 'pro'
  trialStarted?: string
  features: {
    whatsapp: boolean
    emailForward: boolean
    gmail: boolean
    outlook: boolean
    sms: boolean
    slack: boolean
    teams: boolean
    voiceNotes: boolean
    calendar: boolean
    collections: boolean
    morningBrief: boolean
    lunchReminder: boolean
  }
  // App-wide display size (Settings → Appearance). Scales the whole interface up or down for
  // legibility — like OS display scaling — applied as a `zoom` on the root so every px size,
  // icon and gap grows together. Optional/undefined = 'normal' (1×), so existing accounts are
  // unaffected until they choose otherwise.
  displayScale?: 'normal' | 'large' | 'larger' | 'largest'
  // User-arranged Today-dashboard widget layout — which widgets are full-width ("wide") and
  // the order of the rest split across the two columns. Optional: undefined just means "use
  // the shipped default arrangement," so accounts saved before this existed need no backfill.
  dashboardLayout?: { wide: string[]; left: string[]; right: string[] }
  // Same idea, for the Overall/Portfolio page's panels (Portfolio, Overdue, Relationship
  // health) — kept as a separate field since it's a distinct set of widget ids and the person
  // may want a different arrangement per page.
  overallLayout?: { wide: string[]; left: string[]; right: string[] }
  // Per-widget saved height in pixels, set by dragging a widget's resize handle while
  // arranging (Today or Overall — ids don't collide between the two id sets, so one flat map
  // covers both). Absent/undefined means "use its natural content height," which is how every
  // widget renders before this feature is ever touched.
  widgetHeights?: Record<string, number>
}

export interface AppState {
  areas: Area[]
  projects: Project[]
  milestones: Milestone[]
  tasks: Task[]
  people: Person[]
  interactions: Interaction[]
  categories: Category[]
  actions: Action[]
  vendors: Vendor[]
  collections: Collection[]
  trackers: Tracker[]
  entries: Entry[]
  captures: Capture[]
  audit: AuditEvent[]
  settings: Settings
  adminUsers: AdminUser[]
}

// ---------- Helpers ----------

export const DAY = 86400000

export function iso(d: Date): string {
  // Never throw: `Date.toISOString()` raises "RangeError: Invalid time value" on an invalid Date,
  // which — called during render — would crash the whole app. An invalid date falls back to now.
  const t = d.getTime()
  return new Date(Number.isNaN(t) ? Date.now() : t).toISOString().slice(0, 10)
}
export function today(): string {
  return iso(new Date())
}
export function addDays(base: string | Date, n: number): string {
  // Guard both inputs: a malformed `base` (bad stored date string) or a non-finite `n` (e.g. a
  // settings number like followUpDays missing from an older saved blob → undefined) would otherwise
  // produce an invalid Date and make iso() throw, white-screening the app.
  const d = typeof base === 'string' ? new Date(base + 'T12:00:00') : new Date(base)
  const t = d.getTime()
  const from = Number.isNaN(t) ? Date.now() : t
  const days = Number.isFinite(n) ? n : 0
  return iso(new Date(from + days * DAY))
}
// Add whole months to a YYYY-MM-DD date, returning YYYY-MM-DD. Used for the "date watched defaults
// to ~3 months after release" rule. Defensive: a malformed date returns the input unchanged rather
// than throwing. setMonth handles month overflow (e.g. adding to a 31st lands early in the target
// month), which is fine for an "around N months" estimate.
export function addMonths(base: string, n: number): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(base)) return base
  const d = new Date(base + 'T12:00:00')
  if (Number.isNaN(d.getTime())) return base
  d.setMonth(d.getMonth() + (Number.isFinite(n) ? n : 0))
  return iso(d)
}
export function daysAgo(n: number): string {
  return addDays(new Date(), -n)
}
export function daysBetween(a: string, b: string): number {
  return Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / DAY)
}
export function daysSince(d?: string): number {
  if (!d) return 9999
  return daysBetween(d, today())
}
// For a recurring yearly date (birthdays, anniversaries) stored as any YYYY-MM-DD — the year
// on file might be a birth year, not "this year" — this returns the next real occurrence:
// this year's date if it hasn't passed yet, otherwise next year's. Non-recurring dates pass
// through unchanged, so the same "days until" math works for both.
export function nextOccurrence(d: string, recurring: boolean): string {
  if (!recurring) return d
  const [, m, day] = d.split('-')
  const y = new Date().getFullYear()
  const thisYear = `${y}-${m}-${day}`
  return daysBetween(today(), thisYear) < 0 ? `${y + 1}-${m}-${day}` : thisYear
}
export function fmtDate(d?: string): string {
  if (!d) return '—'
  const dt = new Date(d + 'T12:00:00')
  return dt.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}
export function fmtDateLong(d?: string): string {
  if (!d) return '—'
  const dt = new Date(d + 'T12:00:00')
  return dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
}
export function relDue(d?: string): { label: string; tone: 'overdue' | 'today' | 'soon' | 'later' | 'none' } {
  if (!d) return { label: 'no date', tone: 'none' }
  const n = daysBetween(today(), d)
  if (n < 0) return { label: `${-n}d overdue`, tone: 'overdue' }
  if (n === 0) return { label: 'today', tone: 'today' }
  if (n === 1) return { label: 'tomorrow', tone: 'soon' }
  if (n <= 7) return { label: `in ${n}d`, tone: 'soon' }
  return { label: fmtDate(d), tone: 'later' }
}

let idCounter = 0
export function uid(prefix: string): string {
  idCounter += 1
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${Math.floor(Math.random() * 1e6).toString(36)}`
}

export const PRIORITY_LABELS: Record<PriorityScheme, Record<Priority, string>> = {
  p: { P0: 'P0', P1: 'P1', P2: 'P2', P3: 'P3' },
  hml: { P0: 'Urgent', P1: 'High', P2: 'Medium', P3: 'Low' },
  num: { P0: '1', P1: '2', P2: '3', P3: '4' },
}

export const PRIORITY_DESC: Record<Priority, string> = {
  P0: 'Do today',
  P1: 'This week',
  P2: 'This month',
  P3: 'Someday',
}

export const TIER_LABELS: Record<Tier, string> = {
  inner: 'Inner',
  active: 'Active',
  network: 'Network',
  dormant: 'Dormant',
}

// Tier accent colours — used for the coloured edge on contact rows and anywhere a tier needs a
// dot/wash, so an imported contact list reads by relationship tier at a glance.
export const TIER_COLOR: Record<Tier, string> = {
  inner: 'hsl(17 63% 47%)',
  active: 'hsl(152 30% 36%)',
  network: 'hsl(215 55% 52%)',
  dormant: 'hsl(220 9% 60%)',
}

// Default cadence (days) for the four built-in tiers — used when building the default tier list
// for accounts that haven't customised theirs.
const DEFAULT_TIER_CADENCE: Record<string, number> = { inner: 7, active: 14, network: 30, dormant: 90 }

// The authoritative list of tiers for an account. If the user has customised tiers, that list is
// used verbatim; otherwise the four built-ins are returned, honouring any per-tier label/cadence
// overrides an older account saved (from before tiers were fully editable). Either way this is the
// single source every screen reads, so add/rename/delete/reorder all just work.
export function resolveTiers(s: { tiers?: TierDef[]; tierLabels?: Partial<Record<string, string>>; tierCadence?: Record<string, number> }): TierDef[] {
  if (s.tiers && s.tiers.length) return s.tiers
  return (Object.keys(TIER_LABELS) as Tier[]).map(id => ({
    id,
    name: s.tierLabels?.[id]?.trim() || TIER_LABELS[id],
    color: TIER_COLOR[id],
    cadenceDays: s.tierCadence?.[id] ?? DEFAULT_TIER_CADENCE[id] ?? 30,
  }))
}
export function tierDef(s: Parameters<typeof resolveTiers>[0], id: Tier): TierDef | undefined {
  return resolveTiers(s).find(t => t.id === id)
}
// The tier's display name / colour / cadence, resolved from the account's tier list with sensible
// fallbacks so a contact whose tier was deleted still renders instead of breaking.
export function tierLabel(s: Parameters<typeof resolveTiers>[0], t: Tier): string {
  return tierDef(s, t)?.name || TIER_LABELS[t] || t || 'Untiered'
}
export function tierColorOf(s: Parameters<typeof resolveTiers>[0], t: Tier): string {
  return tierDef(s, t)?.color || TIER_COLOR[t] || 'hsl(220 9% 60%)'
}
export function tierCadenceOf(s: Parameters<typeof resolveTiers>[0], t: Tier): number {
  return tierDef(s, t)?.cadenceDays ?? DEFAULT_TIER_CADENCE[t] ?? 30
}

export const STATUS_LABELS: Record<TaskStatus, string> = {
  'inbox': 'Inbox',
  'next': 'Next',
  'in-progress': 'In progress',
  'waiting': 'Waiting on',
  'done': 'Done',
  'dropped': 'Dropped',
}

// A coordinated colour per task status, so status reads at a glance and never clashes with the
// priority palette (which lives in its own column). Distinct hues: blue = queued/next,
// amber = actively in progress, violet = waiting on someone, green = done, grey = inbox/dropped.
export const STATUS_COLOR: Record<TaskStatus, string> = {
  'inbox': 'hsl(220 9% 52%)',
  'next': 'hsl(215 55% 50%)',
  'in-progress': 'hsl(35 80% 46%)',
  'waiting': 'hsl(275 35% 54%)',
  'done': 'hsl(152 30% 38%)',
  'dropped': 'hsl(220 9% 60%)',
}
// Subtle tint set for a status pill / control: a tinted fill, a matching border and readable text.
export function statusTint(s: TaskStatus): { bg: string; border: string; text: string } {
  const c = STATUS_COLOR[s]
  return {
    bg: `color-mix(in srgb, ${c} 12%, hsl(var(--card)))`,
    border: `color-mix(in srgb, ${c} 45%, transparent)`,
    text: `color-mix(in srgb, ${c} 78%, hsl(var(--foreground)))`,
  }
}

export const TYPE_LABELS: Record<TaskType, string> = {
  todo: 'To-do',
  call: 'To-call',
  followup: 'Follow-up',
}

export function personCadence(p: Person, s: Settings): number {
  return p.cadenceDays ?? tierCadenceOf(s, p.tier)
}

export function personOverdueBy(p: Person, s: Settings): number {
  // The cadence timer only starts once you've actually made contact. A brand-new contact with no
  // logged interaction (lastContact undefined) is NOT overdue — otherwise daysSince() returns its
  // 9999 "never" sentinel and every freshly-added contact looks wildly overdue ("9999 days since
  // contact"). Return 0 so they stay out of the "overdue for a call" surfaces until first contact.
  if (!p.lastContact) return 0
  return daysSince(p.lastContact) - personCadence(p, s)
}
