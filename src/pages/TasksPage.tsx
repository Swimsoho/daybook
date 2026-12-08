import React, { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowUpDown, CalendarClock, Check, Download, FileUp, FolderKanban, Mail, MoreHorizontal, Plus, Trash2 } from 'lucide-react'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'
import {
  Priority, PRIORITY_LABELS, STATUS_LABELS, Task, TaskStatus, TYPE_LABELS, addDays, daysSince, fmtDate, today,
} from '@/lib/model'
import { useStore } from '@/lib/store'
import { realProjectIdSet } from '@/lib/projects'
import { ClearFiltersButton, DueChip, EmptyNote, PriorityChip } from '@/components/bits'
import { ExportMenu } from '@/components/ExportMenu'
import { ViewExport } from '@/lib/exportView'
import { NewFromEmailDialog, QuickAdd, scheduleOptions, TaskDetail, TaskDialog, TaskRow } from '@/components/tasks'
import { ColumnDropdown, SPREADSHEET_ACCEPT, downloadXlsxTemplateWithDropdowns, parseSpreadsheetFile } from '@/lib/xlsxTemplate'
import { useIsMobile } from '@/mobile/lib/useIsMobile'

type View = 'today' | 'tomorrow' | 'week' | 'day' | 'area' | 'waiting' | 'someday' | 'done' | 'all' | 'list'
type SortBy = 'due' | 'priority' | 'title' | 'created' | 'area'
const SORT_BY_LABELS: Record<SortBy, string> = {
  due: 'Due date', priority: 'Priority', title: 'Title (A–Z)', created: 'Recently added', area: 'Area',
}

// Category chips should always carry a colour dot. When a category has no colour of its own, fall
// back to a stable colour picked from this palette by hashing its id — so "Bills", "Construction"
// etc. get a consistent dot instead of a blank chip, without writing anything to the data.
const CATEGORY_DOT_FALLBACKS = [
  'hsl(215 48% 52%)', 'hsl(152 32% 40%)', 'hsl(28 65% 50%)', 'hsl(280 35% 55%)',
  'hsl(8 60% 52%)', 'hsl(175 40% 40%)', 'hsl(45 60% 45%)', 'hsl(330 42% 55%)',
  'hsl(255 40% 58%)', 'hsl(120 30% 42%)', 'hsl(200 45% 45%)', 'hsl(15 55% 50%)',
]
function categoryDot(c: { id: string; color?: string }): string {
  if (c.color) return c.color
  let h = 0
  for (let i = 0; i < c.id.length; i++) h = (h * 31 + c.id.charCodeAt(i)) >>> 0
  return CATEGORY_DOT_FALLBACKS[h % CATEGORY_DOT_FALLBACKS.length]
}

// "End of this week" for the bulk due-date picker — the upcoming Friday (today if it's already
// Friday). Any due date inside the next 7 days lands a task in the This Week view, so this is a
// natural, meaningful target for "schedule these for this week".
function endOfWeek(): string {
  const dow = new Date(today() + 'T00:00:00').getDay() // 0 Sun … 6 Sat
  return addDays(today(), (5 - dow + 7) % 7)
}

const VIEWS: { id: View; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'tomorrow', label: 'Tomorrow' },
  { id: 'week', label: 'This Week' },
  { id: 'day', label: 'By Day' },
  { id: 'area', label: 'By Area' },
  { id: 'waiting', label: 'Waiting On' },
  { id: 'someday', label: 'Someday' },
  { id: 'done', label: 'Accomplished' },
  { id: 'all', label: 'Everything' },
  { id: 'list', label: 'List' },
]

export default function TasksPage({ projectFilter, onClearProject }: { projectFilter?: string | null; onClearProject?: () => void }) {
  const { state, updateTask, completeTask, dropTask, deleteTask, reinsertTasks, updateSettings } = useStore()
  const { isMobile } = useIsMobile()
  // How rows are laid out: the concise column table or the roomy stacked cards. A phone can't show a
  // wide multi-column table without side-scrolling, so cards are the default there (unless the person
  // has explicitly chosen a mode); desktop keeps the table default.
  const viewMode = state.settings.taskViewMode ?? (isMobile ? 'card' : 'table')
  const [view, setView] = useState<View>('today')
  const [search, setSearch] = useState('')
  const [areaFilter, setAreaFilter] = useState('all')
  const [prioFilter, setPrioFilter] = useState('all')
  const [catFilter, setCatFilter] = useState('all')
  const [actFilter, setActFilter] = useState('all')
  const [openTask, setOpenTask] = useState<Task | null>(null)
  const [editTask, setEditTask] = useState<Task | null>(null)
  const [adding, setAdding] = useState(false)
  const [addDefaults, setAddDefaults] = useState<Partial<Task> | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [emailOpen, setEmailOpen] = useState(false)
  const [expandAll, setExpandAll] = useState(false)
  const [dragCat, setDragCat] = useState<string | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [sortBy, setSortBy] = useState<SortBy>('due')
  // Today page: group everything by priority (default) or category, drag between groups to move.
  const [todayGroup, setTodayGroup] = useState<'priority' | 'category'>('priority')
  // Off by default: the Tasks page is the to-do list (loose tasks + surfaced project tasks). Turn
  // this on to fold every project's tasks into the list too. Ignored when a project filter is set.
  const [showProjectTasks, setShowProjectTasks] = useState(false)
  const scheme = state.settings.priorityScheme
  const filtersActive = !!search || areaFilter !== 'all' || prioFilter !== 'all' || catFilter !== 'all' || actFilter !== 'all' || !!projectFilter
  const clearAll = () => { setSearch(''); setAreaFilter('all'); setPrioFilter('all'); setCatFilter('all'); setActFilter('all'); onClearProject?.() }

  // Selection is view-scoped — switching tabs starts fresh so a bulk action never silently
  // lands on tasks you can no longer see.
  useEffect(() => { setSelected(new Set()) }, [view])

  function toggleSelect(id: string) {
    setSelected(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id); else next.add(id)
      return next
    })
  }

  const filtered = useMemo(() => {
    let ts = state.tasks.filter(t => !t.parentId) // parents view; children shown expanded
    const sub = state.tasks.filter(t => t.parentId)
    const realIds = realProjectIdSet(state)
    const matches = (t: Task) =>
      (areaFilter === 'all' || t.areaId === areaFilter) &&
      (prioFilter === 'all' || t.priority === prioFilter) &&
      (catFilter === 'all' || t.categoryIds.includes(catFilter)) &&
      (actFilter === 'all' || (t.actionIds ?? []).includes(actFilter)) &&
      // Real-project tasks live in the Projects section and stay off this list unless surfaced
      // (showInTodo). A task filed only to a *label* is a plain to-do and always shows. A chosen
      // project filter scopes to that project; the "Show project tasks" toggle reveals them all.
      (projectFilter
        ? (projectFilter === '__none__' ? !t.projectId : t.projectId === projectFilter)
        : (showProjectTasks || !t.projectId || !realIds.has(t.projectId) || !!t.showInTodo)) &&
      (!search || t.title.toLowerCase().includes(search.toLowerCase()))

    // include parents whose subtasks match
    ts = ts.filter(t => matches(t) || sub.some(k => k.parentId === t.id && matches(k)))

    switch (view) {
      case 'today':
        // Today is now a full triage board: every open loose task, grouped by priority (or
        // category) below so you can see and move all of them — not a due-date-filtered subset.
        // The grouping + drag-between-groups happens in `todayGroups` / the render.
        return ts.filter(t => t.status !== 'done' && t.status !== 'dropped')
      case 'tomorrow':
        // Everything actually dated for tomorrow — the day-ahead glance, so nothing sneaks up.
        return ts.filter(t => t.status !== 'done' && t.status !== 'dropped' && t.due === addDays(today(), 1))
      case 'week':
        return ts.filter(t => t.status !== 'done' && t.status !== 'dropped' && (['P0', 'P1'].includes(t.priority) || (t.due && daysSince(t.due) >= -7)))
      case 'waiting':
        return ts.filter(t => t.status === 'waiting')
      case 'someday':
        return ts.filter(t => t.priority === 'P3' && t.status !== 'done' && t.status !== 'dropped')
      case 'done':
        return state.tasks.filter(t => (t.status === 'done' || t.status === 'dropped') && matches(t)).sort((a, b) => (b.completedAt ?? '').localeCompare(a.completedAt ?? ''))
      case 'day':
      case 'area':
      case 'all':
      case 'list':
        return ts.filter(t => t.status !== 'done' && t.status !== 'dropped')
    }
  }, [state.tasks, view, search, areaFilter, prioFilter, catFilter, actFilter, projectFilter, showProjectTasks])

  // Sort honours the chosen key; undated tasks always sort last for date-based orders. Default is
  // due date (soonest first). 'done' keeps its own recency order set above.
  const areaName = (id?: string) => state.areas.find(a => a.id === id)?.name ?? '~'
  const sorted = view === 'done' ? filtered : [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'due': return (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99') || a.priority.localeCompare(b.priority)
      case 'priority': return a.priority.localeCompare(b.priority) || (a.due ?? '9999-99-99').localeCompare(b.due ?? '9999-99-99')
      case 'title': return a.title.localeCompare(b.title)
      case 'created': return (b.created ?? '').localeCompare(a.created ?? '')
      case 'area': return areaName(a.areaId).localeCompare(areaName(b.areaId)) || a.priority.localeCompare(b.priority)
    }
  })

  // "By Day" grouping — bucket the (sorted) tasks under Overdue / each due day / No date, so you
  // can see the day-by-day allocation. Dated days are measured against your daily capacity.
  const capacity = state.settings.dailyCapacity
  const dayGroups = useMemo(() => {
    if (view !== 'day') return null
    const groups = new Map<string, Task[]>()
    for (const t of sorted) {
      const key = !t.due ? 'nodate' : (daysSince(t.due) > 0 ? 'overdue' : t.due)
      if (!groups.has(key)) groups.set(key, [])
      groups.get(key)!.push(t)
    }
    const dateKeys = [...groups.keys()].filter(k => k !== 'overdue' && k !== 'nodate').sort()
    const label = (d: string) => {
      if (d === today()) return 'Today'
      if (d === addDays(today(), 1)) return 'Tomorrow'
      const dt = new Date(d + 'T00:00:00')
      return dt.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
    }
    const out: { key: string; label: string; tasks: Task[]; capacity: boolean }[] = []
    if (groups.has('overdue')) out.push({ key: 'overdue', label: 'Overdue', tasks: groups.get('overdue')!, capacity: false })
    for (const k of dateKeys) out.push({ key: k, label: label(k), tasks: groups.get(k)!, capacity: true })
    if (groups.has('nodate')) out.push({ key: 'nodate', label: 'No date', tasks: groups.get('nodate')!, capacity: false })
    return out
  }, [view, sorted, capacity])

  // Export the current view (or just the selected tasks) — the same rows drive both Excel and PDF.
  function taskExportData(): ViewExport {
    const source = selected.size > 0 ? sorted.filter(t => selected.has(t.id)) : sorted
    const headers = ['Title', 'Type', 'Area', 'Project', 'Category', 'Action', 'Contact', 'Priority', 'Status', 'Due', 'Est (min)', 'Created']
    const rows: (string | number)[][] = source.map(t => [
      t.title, TYPE_LABELS[t.type],
      state.areas.find(a => a.id === t.areaId)?.name ?? '',
      state.projects.find(p => p.id === t.projectId)?.name ?? '',
      state.categories.find(c => t.categoryIds.includes(c.id))?.name ?? '',
      state.actions.find(a => (t.actionIds ?? []).includes(a.id))?.name ?? '',
      state.people.find(p => p.id === t.personId)?.name ?? '',
      PRIORITY_LABELS[scheme][t.priority], STATUS_LABELS[t.status], t.due ?? '', t.estMinutes ?? '', t.created,
    ])
    const viewLabel = VIEWS.find(v => v.id === view)?.label ?? ''
    return {
      title: `Tasks — ${viewLabel}`,
      subtitle: [selected.size > 0 ? `${selected.size} selected` : '', filtersActive ? 'filtered view' : ''].filter(Boolean).join(' · ') || undefined,
      headers, rows, filenameBase: `daybook-tasks-${view}`,
    }
  }

  // Today triage board — all open tasks bucketed by priority or category. Each bucket is a drop
  // target: dragging a task onto it sets that priority / category (the "move them" the user asked
  // for). `dropPatch` is what a drop into this group applies.
  const todayGroups = useMemo(() => {
    if (view !== 'today') return null
    if (todayGroup === 'priority') {
      return (['P0', 'P1', 'P2', 'P3'] as Priority[])
        .map(p => ({ key: p, label: PRIORITY_LABELS[scheme][p], color: undefined as string | undefined, tasks: sorted.filter(t => t.priority === p), dropPatch: { priority: p } as Partial<Task>, moveLabel: PRIORITY_LABELS[scheme][p] }))
        .filter(g => g.tasks.length > 0)
    }
    const cats = state.categories.filter(c => c.active && c.level === 0)
    const groups = cats
      .map(c => ({ key: c.id, label: c.name, color: categoryDot(c), tasks: sorted.filter(t => t.categoryIds.includes(c.id)), dropPatch: { categoryIds: [c.id] } as Partial<Task>, moveLabel: c.name }))
      .filter(g => g.tasks.length > 0)
    const uncategorized = sorted.filter(t => !t.categoryIds.some(id => cats.some(c => c.id === id)))
    if (uncategorized.length) groups.push({ key: '__none__', label: 'No category', color: 'hsl(215 15% 65%)', tasks: uncategorized, dropPatch: { categoryIds: [] } as Partial<Task>, moveLabel: 'No category' })
    return groups
  }, [view, todayGroup, sorted, state.categories, scheme])

  const groupedByArea = view === 'area'
    ? state.areas.filter(a => a.active).map(a => ({ area: a, tasks: sorted.filter(t => t.areaId === a.id) }))
    : null

  const doneStats = view === 'done' ? {
    today: sorted.filter(t => t.completedAt === today()).length,
    week: sorted.filter(t => t.completedAt && daysSince(t.completedAt) <= 7).length,
  } : null

  // The full set of task ids on screen right now, regardless of which layout renders them —
  // used by the "select all visible" checkbox so it works the same in every view.
  const allVisibleIds = groupedByArea ? groupedByArea.flatMap(g => g.tasks.map(t => t.id)) : sorted.map(t => t.id)
  // Note: todayGroups is derived from `sorted`, so sorted.map covers it for select-all too.
  const allVisibleSelected = allVisibleIds.length > 0 && allVisibleIds.every(id => selected.has(id))

  function toggleSelectAllVisible() {
    setSelected(prev => {
      const next = new Set(prev)
      if (allVisibleSelected) allVisibleIds.forEach(id => next.delete(id))
      else allVisibleIds.forEach(id => next.add(id))
      return next
    })
  }

  function bulkApply(patch: Partial<Task>, label: string) {
    const ids = Array.from(selected)
    ids.forEach(id => updateTask(id, patch, label))
    toast.success(`${label} — ${ids.length} task${ids.length === 1 ? '' : 's'}`)
    setSelected(new Set())
  }
  function bulkDone() {
    const ids = Array.from(selected)
    ids.forEach(id => completeTask(id))
    toast.success(`Marked done — ${ids.length} task${ids.length === 1 ? '' : 's'}`)
    setSelected(new Set())
  }
  function bulkDrop() {
    const ids = Array.from(selected)
    ids.forEach(id => dropTask(id, 'Bulk dropped from Tasks list'))
    toast(`Dropped — ${ids.length} task${ids.length === 1 ? '' : 's'}`)
    setSelected(new Set())
  }
  function bulkDelete() {
    const ids = Array.from(selected)
    const removed = ids.flatMap(id => deleteTask(id))
    toast(`Deleted permanently — ${ids.length} task${ids.length === 1 ? '' : 's'}`, {
      action: { label: 'Undo', onClick: () => reinsertTasks(removed) },
      duration: 6000,
    })
    setSelected(new Set())
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      {/* View tabs */}
      <div className="flex flex-wrap items-center gap-1">
        {VIEWS.map(v => (
          <button
            key={v.id}
            onClick={() => setView(v.id)}
            className={cn(
              'px-3 py-1.5 text-[12.5px] border rounded-sm transition-colors',
              view === v.id ? 'bg-primary text-primary-foreground border-primary' : 'border-transparent hover:border-border hover:bg-accent',
            )}
          >
            {v.label}
          </button>
        ))}
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {view !== 'list' && (
            <div className="inline-flex rounded-md border border-border bg-card p-0.5" role="group" aria-label="Row layout">
              {(['table', 'card'] as const).map(m => (
                <button
                  key={m}
                  onClick={() => updateSettings({ taskViewMode: m })}
                  className={cn(
                    'h-7 px-2.5 text-[11.5px] rounded-[5px] transition-colors',
                    viewMode === m ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground',
                  )}
                  title={m === 'table' ? 'Concise columns with sortable, filterable headers' : 'Roomy stacked rows'}
                >
                  {m === 'table' ? 'Table' : 'Cards'}
                </button>
              ))}
            </div>
          )}
          {viewMode === 'card' && <Button variant="outline" size="sm" className="h-8" onClick={() => setExpandAll(v => !v)}>{expandAll ? 'Collapse all' : 'Expand all'}</Button>}
          <ExportMenu getData={taskExportData} />
          <Button variant="outline" size="sm" className="h-8" onClick={() => setImportOpen(true)}><FileUp className="h-3.5 w-3.5 mr-1.5" />Import</Button>
          <Button variant="outline" size="sm" className="h-8" onClick={() => setEmailOpen(true)} title="Create a task from an email — paste, upload an .eml, or drag one in"><Mail className="h-3.5 w-3.5 mr-1.5" />From email</Button>
          <Button size="sm" className="h-8" onClick={() => setAdding(true)}><Plus className="h-3.5 w-3.5 mr-1.5" />Add task</Button>
        </div>
      </div>

      {/* Filters */}
      <div className="flex flex-wrap gap-2">
        <Input placeholder="Search tasks…" value={search} onChange={e => setSearch(e.target.value)} className="h-8 w-52 bg-card" />
        <Select value={areaFilter} onValueChange={setAreaFilter}>
          <SelectTrigger className="h-8 w-40 bg-card text-[12.5px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All areas</SelectItem>
            {state.areas.filter(a => a.active).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={prioFilter} onValueChange={setPrioFilter}>
          <SelectTrigger className="h-8 w-36 bg-card text-[12.5px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All priorities</SelectItem>
            {(['P0', 'P1', 'P2', 'P3'] as Priority[]).map(p => <SelectItem key={p} value={p}>{PRIORITY_LABELS[scheme][p]}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={catFilter} onValueChange={setCatFilter}>
          <SelectTrigger className="h-8 w-40 bg-card text-[12.5px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All categories</SelectItem>
            {state.categories.filter(c => c.active).map(c => <SelectItem key={c.id} value={c.id}>{c.level > 0 ? '› ' : ''}{c.name}</SelectItem>)}
          </SelectContent>
        </Select>
        <Select value={actFilter} onValueChange={setActFilter}>
          <SelectTrigger className="h-8 w-36 bg-card text-[12.5px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All actions</SelectItem>
            {state.actions.filter(a => a.active).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}
          </SelectContent>
        </Select>
        {view === 'today' && (
          <div className="inline-flex items-center rounded-md border border-border bg-card h-8 px-1 gap-0.5" role="group" aria-label="Group Today by">
            <span className="text-[11px] text-muted-foreground pl-1 pr-0.5">Group:</span>
            {(['priority', 'category'] as const).map(g => (
              <button
                key={g}
                onClick={() => setTodayGroup(g)}
                className={cn('h-6 px-2 text-[11.5px] rounded-[5px] capitalize transition-colors', todayGroup === g ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground')}
              >
                {g}
              </button>
            ))}
          </div>
        )}
        {view !== 'list' && (
          <Select value={sortBy} onValueChange={v => setSortBy(v as SortBy)}>
            <SelectTrigger className="h-8 w-44 bg-card text-[12.5px]">
              <span className="inline-flex items-center gap-1.5 text-muted-foreground"><ArrowUpDown className="h-3.5 w-3.5" />Sort: <span className="text-foreground">{SORT_BY_LABELS[sortBy]}</span></span>
            </SelectTrigger>
            <SelectContent>
              {(Object.keys(SORT_BY_LABELS) as SortBy[]).map(k => <SelectItem key={k} value={k}>{SORT_BY_LABELS[k]}</SelectItem>)}
            </SelectContent>
          </Select>
        )}
        {/* Project tasks stay in the Projects section; flip this to fold them all into the list.
            Hidden when a project is already selected in the filter bar (that scopes to it). */}
        {!projectFilter && (
          <button
            type="button"
            onClick={() => setShowProjectTasks(v => !v)}
            title="Tasks filed to a project live in the Projects section. Turn this on to include them all here."
            className={cn(
              'inline-flex items-center gap-1.5 h-8 rounded-md border px-2.5 text-[12px] transition-colors',
              showProjectTasks ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground hover:text-foreground',
            )}
          >
            <FolderKanban className="h-3.5 w-3.5" />Project tasks
          </button>
        )}
        <ClearFiltersButton active={filtersActive} onClear={clearAll} />
      </div>

      {/* Category chips — click to filter, drag a task onto one to re-categorize */}
      <div className="flex flex-wrap items-center gap-1.5 -mt-1">
        <span className="text-[10.5px] uppercase tracking-[0.12em] text-muted-foreground shrink-0 mr-1">Categories</span>
        {state.categories.filter(c => c.active && c.level === 0).map(c => (
          <button
            key={c.id}
            onClick={() => setCatFilter(catFilter === c.id ? 'all' : c.id)}
            onDragOver={e => { e.preventDefault(); setDragCat(c.id) }}
            onDragLeave={() => setDragCat(null)}
            onDrop={e => {
              e.preventDefault(); setDragCat(null)
              const id = e.dataTransfer.getData('text/task-id')
              if (!id) return
              updateTask(id, { categoryIds: [c.id] }, `dragged onto category ${c.name}`)
              toast.success(`Re-categorized as ${c.name}`)
            }}
            className={cn(
              'inline-flex items-center gap-1.5 px-2.5 py-1 text-[12px] border rounded-full whitespace-nowrap shrink-0 transition-all',
              catFilter === c.id ? 'bg-primary text-primary-foreground border-primary' : 'bg-card border-border hover:bg-accent',
              dragCat === c.id && 'ring-2 ring-[hsl(17_63%_47%)] scale-105 border-[hsl(17_63%_47%)]',
            )}
          >
            <span className="h-2 w-2 rounded-full shrink-0" style={{ background: categoryDot(c) }} />
            {c.name}
          </button>
        ))}
        <span className="text-[10.5px] text-muted-foreground italic ml-1">drag a task onto a chip to re-categorize</span>
      </div>

      {/* Bulk selection + actions */}
      {allVisibleIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground cursor-pointer select-none shrink-0">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 accent-[hsl(var(--primary))] cursor-pointer"
              checked={allVisibleSelected}
              onChange={toggleSelectAllVisible}
            />
            {selected.size > 0 ? <span className="font-medium text-foreground">{selected.size} selected</span> : `Select all (${allVisibleIds.length})`}
          </label>
          {selected.size > 0 && (
            <>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px]" onClick={() => setSelected(new Set())}>Clear</Button>
              <span className="h-4 w-px bg-border" />
              <Button variant="outline" size="sm" className="h-7 px-2 text-[12px]" onClick={bulkDone}><Check className="h-3.5 w-3.5 mr-1" />Mark done</Button>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px] text-[hsl(8_60%_41%)]" onClick={bulkDrop}>Drop</Button>
              <Button variant="ghost" size="sm" className="h-7 px-2 text-[12px] text-[hsl(8_60%_41%)]" onClick={bulkDelete}><Trash2 className="h-3.5 w-3.5 mr-1" />Delete</Button>
              <span className="h-4 w-px bg-border" />
              <span className="text-[11px] text-muted-foreground">Priority</span>
              {(['P0', 'P1', 'P2', 'P3'] as Priority[]).map(p => (
                <button
                  key={p}
                  onClick={() => bulkApply({ priority: p }, `bulk priority → ${PRIORITY_LABELS[scheme][p]}`)}
                  className="px-2 py-1 text-[11px] border border-border rounded-sm bg-card hover:bg-accent"
                >
                  {PRIORITY_LABELS[scheme][p]}
                </button>
              ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]">Status ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  {(['next', 'in-progress', 'waiting'] as TaskStatus[]).map(st => (
                    <DropdownMenuItem key={st} onClick={() => bulkApply({ status: st, waitingSince: st === 'waiting' ? today() : undefined }, `bulk status → ${STATUS_LABELS[st]}`)}>
                      {STATUS_LABELS[st]}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]">Move to area ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-72 overflow-y-auto">
                  {state.areas.filter(a => a.active).map(a => (
                    <DropdownMenuItem key={a.id} onClick={() => bulkApply({ areaId: a.id, projectId: undefined }, `bulk moved to ${a.name}`)}>
                      <span className="h-2 w-2 rounded-full mr-2 shrink-0" style={{ background: a.color }} />{a.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]">Move to project ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-72 overflow-y-auto">
                  <DropdownMenuItem onClick={() => bulkApply({ projectId: undefined }, 'bulk removed from project')}>
                    <span className="text-muted-foreground">No project</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {state.projects.filter(p => p.status === 'active' || p.status === 'on-hold').map(p => (
                    <DropdownMenuItem key={p.id} onClick={() => bulkApply({ projectId: p.id, areaId: p.areaId }, `bulk moved to project ${p.name}`)}>
                      {p.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]">Category ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-72 overflow-y-auto">
                  <DropdownMenuItem onClick={() => bulkApply({ categoryIds: [] }, 'bulk category cleared')}>
                    <span className="text-muted-foreground">No category</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {state.categories.filter(c => c.active).map(c => (
                    <DropdownMenuItem key={c.id} onClick={() => bulkApply({ categoryIds: [c.id] }, `bulk re-categorized as ${c.name}`)}>
                      {c.color && <span className="h-2 w-2 rounded-full mr-2 shrink-0" style={{ background: c.color }} />}
                      {c.level > 0 ? '› ' : ''}{c.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]">Action ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent className="max-h-72 overflow-y-auto">
                  <DropdownMenuItem onClick={() => bulkApply({ actionIds: [] }, 'bulk action cleared')}>
                    <span className="text-muted-foreground">No action</span>
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  {state.actions.filter(a => a.active).map(a => (
                    <DropdownMenuItem key={a.id} onClick={() => bulkApply({ actionIds: [a.id] }, `bulk action → ${a.name}`)}>
                      {a.color && <span className="h-2 w-2 rounded-full mr-2 shrink-0" style={{ background: a.color }} />}
                      {a.name}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <span className="h-4 w-px bg-border" />
              {/* Bulk due date — schedule the selected tasks onto Today / This Week in one move.
                  A task is "on Today" when it's due today (or overdue); "on This Week" when due
                  within the next 7 days. So these quick picks put tasks exactly where the user
                  expects them, and the date box handles any specific day. */}
              <DropdownMenu>
                <DropdownMenuTrigger asChild><Button variant="outline" size="sm" className="h-7 px-2 text-[12px]"><CalendarClock className="h-3.5 w-3.5 mr-1" />Due date ▾</Button></DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuItem onClick={() => bulkApply({ due: today() }, 'bulk due → today')}>Today <span className="ml-auto text-[10.5px] text-muted-foreground">→ Today</span></DropdownMenuItem>
                  <DropdownMenuItem onClick={() => bulkApply({ due: addDays(today(), 1) }, 'bulk due → tomorrow')}>Tomorrow</DropdownMenuItem>
                  <DropdownMenuItem onClick={() => bulkApply({ due: endOfWeek() }, 'bulk due → end of this week')}>End of this week <span className="ml-auto text-[10.5px] text-muted-foreground">→ This Week</span></DropdownMenuItem>
                  <DropdownMenuItem onClick={() => bulkApply({ due: addDays(today(), 7) }, 'bulk due → next week')}>Next week (+7 days)</DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onClick={() => bulkApply({ due: undefined }, 'bulk due cleared')}><span className="text-muted-foreground">Clear due date</span></DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <input
                type="date"
                title="Set a specific due date on all selected tasks"
                onChange={e => { if (e.target.value) bulkApply({ due: e.target.value }, `bulk due → ${fmtDate(e.target.value)}`) }}
                className="h-7 px-1.5 text-[11.5px] border border-border rounded-sm bg-card text-muted-foreground hover:text-foreground cursor-pointer outline-none"
              />
            </>
          )}
        </div>
      )}

      {/* Accomplished header */}
      {doneStats && (
        <div className="flex gap-6 border border-border bg-card px-4 py-2.5 text-[13px]">
          <span><b className="font-display text-lg tabular">{doneStats.today}</b> <span className="text-muted-foreground">finished today</span></span>
          <span><b className="font-display text-lg tabular">{doneStats.week}</b> <span className="text-muted-foreground">this week</span></span>
          <span className="text-muted-foreground italic self-center ml-auto">Done is archived, never deleted — the day moved.</span>
        </div>
      )}

      {/* List */}
      {view === 'today' && todayGroups ? (
        <div className="grid grid-cols-1 gap-4">
          {todayGroups.length === 0 && <EmptyNote>Nothing open — every task is done or dropped.</EmptyNote>}
          {todayGroups.map(g => (
            <section
              key={g.key}
              className="border border-border bg-card shadow-sm rounded-lg transition-shadow [&.dragover]:ring-2 [&.dragover]:ring-[hsl(17_63%_47%)]"
              onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('dragover') }}
              onDragLeave={e => e.currentTarget.classList.remove('dragover')}
              onDrop={e => {
                e.preventDefault(); e.currentTarget.classList.remove('dragover')
                const id = e.dataTransfer.getData('text/task-id')
                if (!id) return
                const t = state.tasks.find(x => x.id === id)
                if (!t) return
                // Already in this bucket? nothing to do.
                if (todayGroup === 'priority' ? t.priority === g.key : t.categoryIds.includes(g.key)) return
                updateTask(id, g.dropPatch, `moved to ${g.moveLabel}`)
                toast.success(`Moved to ${g.moveLabel}`)
              }}
            >
              <div className="px-4 py-2.5 flex items-center gap-2.5 border-b border-border">
                {todayGroup === 'priority' ? <PriorityChip p={g.key as Priority} /> : <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: g.color }} />}
                <span className="font-display text-[14.5px] font-semibold">{g.label}</span>
                <span className="text-[10.5px] text-muted-foreground italic">drop a task here to move it{todayGroup === 'priority' ? ' to this priority' : ' to this category'}</span>
                <span className="text-[11px] text-muted-foreground tabular ml-auto">{g.tasks.length}</span>
              </div>
              {viewMode === 'table' ? (
                <TaskListTable tasks={g.tasks} selected={selected} onToggleSelect={toggleSelect} onOpen={setOpenTask} bare />
              ) : g.tasks.map(t => (
                <TaskRow key={t.id} task={t} onOpen={setOpenTask} expandAll={expandAll} selected={selected.has(t.id)} onToggleSelect={toggleSelect} />
              ))}
            </section>
          ))}
        </div>
      ) : view === 'day' && dayGroups ? (
        <div className="grid grid-cols-1 gap-4">
          {dayGroups.length === 0 && <EmptyNote>No tasks to lay out by day.</EmptyNote>}
          {dayGroups.map(g => {
            const over = g.capacity && g.tasks.length > capacity
            return (
              <section key={g.key} className="border border-border bg-card shadow-sm rounded-lg">
                <div className="px-4 py-2.5 flex items-center gap-2.5 border-b border-border">
                  <span className={cn('font-display text-[14.5px] font-semibold', g.key === 'overdue' && 'text-[hsl(8_60%_41%)]')}>{g.label}</span>
                  {g.capacity ? (
                    <span className={cn('text-[11px] tabular ml-auto px-1.5 py-0.5 rounded-sm', over ? 'bg-[hsl(8_62%_46%_/_0.12)] text-[hsl(8_60%_38%)] font-semibold' : 'text-muted-foreground')}>
                      {g.tasks.length} of {capacity}{over && ' · over'}
                    </span>
                  ) : (
                    <span className="text-[11px] tabular text-muted-foreground ml-auto">{g.tasks.length}</span>
                  )}
                </div>
                {viewMode === 'table' ? (
                  <TaskListTable tasks={g.tasks} selected={selected} onToggleSelect={toggleSelect} onOpen={setOpenTask} bare />
                ) : g.tasks.map(t => (
                  <TaskRow key={t.id} task={t} onOpen={setOpenTask} expandAll={expandAll} selected={selected.has(t.id)} onToggleSelect={toggleSelect} />
                ))}
              </section>
            )
          })}
        </div>
      ) : view === 'list' ? (
        <TaskListTable tasks={sorted} selected={selected} onToggleSelect={toggleSelect} onOpen={setOpenTask} />
      ) : groupedByArea ? (
        <div className="grid grid-cols-1 gap-4">
          {groupedByArea.map(({ area, tasks }) => (
            <section
              key={area.id}
              className="border border-border bg-card shadow-sm rounded-lg transition-shadow [&.dragover]:ring-2 [&.dragover]:ring-[hsl(17_63%_47%)]"
              onDragOver={e => { e.preventDefault(); e.currentTarget.classList.add('dragover') }}
              onDragLeave={e => e.currentTarget.classList.remove('dragover')}
              onDrop={e => {
                e.preventDefault(); e.currentTarget.classList.remove('dragover')
                const id = e.dataTransfer.getData('text/task-id')
                if (!id) return
                const t = state.tasks.find(x => x.id === id)
                if (t?.areaId === area.id) return
                updateTask(id, { areaId: area.id, projectId: undefined }, `dragged into ${area.name}`)
                toast.success(`Moved to ${area.name}`)
              }}
            >
              <div className="px-4 py-2.5 flex items-center gap-2.5 border-b border-border">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: area.color }} />
                <span className="font-display text-[14.5px] font-semibold">{area.name}</span>
                <span className="text-[10.5px] text-muted-foreground italic">drop a task here to move it</span>
                <span className="text-[11px] text-muted-foreground tabular ml-auto">{tasks.length} open</span>
                <Button size="sm" variant="outline" className="h-6 px-2 text-[11px]" onClick={() => { setAddDefaults({ areaId: area.id }); setAdding(true) }}>
                  <Plus className="h-3 w-3 mr-1" />Task
                </Button>
              </div>
              <QuickAdd areaId={area.id} collapsible />
              {tasks.length === 0 && <EmptyNote>Nothing open here — type above or drag a task in.</EmptyNote>}
              {tasks.length > 0 && (viewMode === 'table' ? (
                <TaskListTable tasks={tasks} selected={selected} onToggleSelect={toggleSelect} onOpen={setOpenTask} hideAreaCol bare />
              ) : tasks.map(t => (
                <TaskRow key={t.id} task={t} showArea={false} onOpen={setOpenTask} expandAll={expandAll} selected={selected.has(t.id)} onToggleSelect={toggleSelect} />
              )))}
            </section>
          ))}
        </div>
      ) : viewMode === 'table' && view !== 'done' ? (
        <TaskListTable tasks={sorted} selected={selected} onToggleSelect={toggleSelect} onOpen={setOpenTask} />
      ) : (
        <section className="border border-border bg-card shadow-sm rounded-lg">
          {sorted.length === 0 && <EmptyNote>Nothing in this view{view === 'someday' ? ' — the backlog rests until the weekly review' : ''}.</EmptyNote>}
          {sorted.map(t => (
            <div key={t.id}>
              <TaskRow task={t} onOpen={setOpenTask} expandAll={expandAll} selected={selected.has(t.id)} onToggleSelect={toggleSelect} />
              {view === 'done' && t.completedAt && (
                <div className="px-11 -mt-1 pb-1 text-[11px] text-muted-foreground tabular">
                  {t.status === 'dropped' ? `dropped ${fmtDate(t.completedAt)}${t.droppedReason ? ` — ${t.droppedReason}` : ''}` : `completed ${fmtDate(t.completedAt)}`}
                </div>
              )}
            </div>
          ))}
        </section>
      )}

      {view === 'waiting' && sorted.length > 0 && (
        <p className="text-[12px] text-muted-foreground italic">Waiting-on items auto-nudge you to chase after 5 quiet days.</p>
      )}

      <TaskDetail task={openTask} onClose={() => setOpenTask(null)} onEdit={t => setEditTask(t)} />
      <TaskDialog open={!!editTask || adding} onClose={() => { setEditTask(null); setAdding(false); setAddDefaults(null) }} task={editTask} defaults={addDefaults ?? undefined} />
      <ImportTasksDialog open={importOpen} onClose={() => setImportOpen(false)} />
      <NewFromEmailDialog open={emailOpen} onClose={() => setEmailOpen(false)} />
    </div>
  )
}

// ================== "List" view — every task as a sortable, checkable table ==================

type SortKey = 'title' | 'type' | 'area' | 'project' | 'category' | 'action' | 'priority' | 'status' | 'due'

const SORT_LABELS: Record<SortKey, string> = {
  title: 'Title', type: 'Type', area: 'Area', project: 'Project', category: 'Category', action: 'Action', priority: 'Priority', status: 'Status', due: 'Due',
}

// Which header columns carry their own little filter control. Filtering lives right on the
// header (as requested) and composes with — i.e. narrows further than — whatever page-level
// filters already produced `tasks`.
type ColFilterKey = 'area' | 'category' | 'priority' | 'status'

export function TaskListTable({ tasks, selected, onToggleSelect, onOpen, hideAreaCol = false, bare = false, compact = false }: {
  tasks: Task[]
  selected?: Set<string>
  onToggleSelect?: (id: string) => void
  onOpen: (t: Task) => void
  // In the "By Area" grouping the area is already the section header, so the column would just
  // repeat it — hide it there to keep rows tight.
  hideAreaCol?: boolean
  // When embedded inside a group card (By Day / By Area) drop the table's own card chrome so it
  // doesn't render a border-inside-a-border.
  bare?: boolean
  // Narrow-column variant for dashboard widgets: only Title · Area · Category · Priority · Due,
  // no header filters or Actions column, no min-width — one tight line per task, still sortable.
  compact?: boolean
}) {
  const { state, updateTask, completeTask, deleteTask, reinsertTasks } = useStore()
  const scheme = state.settings.priorityScheme
  const [sortKey, setSortKey] = useState<SortKey>('priority')
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  // Per-column header filters. 'all' = no constraint. Values are ids for area/category, the raw
  // Priority/Status codes for those two.
  const [colFilter, setColFilter] = useState<Record<ColFilterKey, string>>({ area: 'all', category: 'all', priority: 'all', status: 'all' })
  const setCF = (k: ColFilterKey, v: string) => setColFilter(f => ({ ...f, [k]: v }))
  const cfActive = Object.values(colFilter).some(v => v !== 'all')

  // Options for each header filter are built from what's actually present in these rows, so the
  // dropdowns never offer a value that would show nothing.
  const filterOpts = useMemo(() => {
    const areaIds = new Set<string>(), catIds = new Set<string>(), prios = new Set<string>(), stats = new Set<string>()
    for (const t of tasks) {
      if (t.areaId) areaIds.add(t.areaId)
      t.categoryIds.forEach(c => catIds.add(c))
      prios.add(t.priority)
      stats.add(t.status)
    }
    return {
      areas: state.areas.filter(a => areaIds.has(a.id)),
      cats: state.categories.filter(c => catIds.has(c.id)),
      prios: (['P0', 'P1', 'P2', 'P3'] as Priority[]).filter(p => prios.has(p)),
      stats: (['inbox', 'next', 'in-progress', 'waiting', 'done', 'dropped'] as TaskStatus[]).filter(s => stats.has(s)),
    }
  }, [tasks, state.areas, state.categories])

  const filtered = useMemo(() => tasks.filter(t =>
    (colFilter.area === 'all' || t.areaId === colFilter.area) &&
    (colFilter.category === 'all' || t.categoryIds.includes(colFilter.category)) &&
    (colFilter.priority === 'all' || t.priority === colFilter.priority) &&
    (colFilter.status === 'all' || t.status === colFilter.status)
  ), [tasks, colFilter])

  function valueFor(t: Task, key: SortKey): string {
    switch (key) {
      case 'title': return t.title.toLowerCase()
      case 'type': return t.type
      case 'area': return (state.areas.find(a => a.id === t.areaId)?.name ?? '').toLowerCase()
      case 'project': return (state.projects.find(p => p.id === t.projectId)?.name ?? '').toLowerCase()
      case 'category': return (state.categories.find(c => t.categoryIds.includes(c.id))?.name ?? '').toLowerCase()
      case 'action': return (state.actions.find(a => (t.actionIds ?? []).includes(a.id))?.name ?? '').toLowerCase()
      case 'priority': return t.priority
      case 'status': return t.status
      case 'due': return t.due ?? '9999-99-99'
    }
  }

  const rows = useMemo(() => {
    const arr = [...filtered].sort((a, b) => valueFor(a, sortKey).localeCompare(valueFor(b, sortKey)))
    return sortDir === 'asc' ? arr : arr.reverse()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtered, sortKey, sortDir, state.areas, state.projects, state.categories, state.actions])

  function headerClick(key: SortKey) {
    if (key === sortKey) setSortDir(d => (d === 'asc' ? 'desc' : 'asc'))
    else { setSortKey(key); setSortDir('asc') }
  }

  const columns = (compact
    ? (['title', 'area', 'category', 'priority', 'due'] as SortKey[])
    : (['title', 'type', 'area', 'project', 'category', 'action', 'priority', 'status', 'due'] as SortKey[]))
    .filter(k => !(hideAreaCol && k === 'area'))

  // Shared one-tap quick actions — complete, move to Today / Tomorrow, delete — all with Undo.
  const qaComplete = (t: Task) => {
    const prev = t.status
    completeTask(t.id)
    toast.success('Done — archived, never deleted', {
      action: { label: 'Undo', onClick: () => updateTask(t.id, { status: prev, completedAt: undefined }, 'undo complete') },
      duration: 6000,
    })
  }
  const qaReopen = (t: Task) => { updateTask(t.id, { status: 'next', completedAt: undefined, droppedReason: undefined }, 'reopened'); toast.success('Reopened') }
  const qaDue = (t: Task, d: string, label: string) => { updateTask(t.id, { due: d }, `due → ${label}`); toast.success(`Moved to ${label}`) }
  const qaDelete = (t: Task) => {
    const removed = deleteTask(t.id)
    toast('Deleted permanently', { description: t.title, action: { label: 'Undo', onClick: () => reinsertTasks(removed) }, duration: 6000 })
  }

  // The tiny filter control that sits under a sortable header label. Stops click-to-sort from
  // firing when you interact with the dropdown.
  function HeaderFilter({ ckey, options }: { ckey: ColFilterKey; options: { value: string; label: string }[] }) {
    return (
      <select
        value={colFilter[ckey]}
        onClick={e => e.stopPropagation()}
        onChange={e => { e.stopPropagation(); setCF(ckey, e.target.value) }}
        className={cn(
          'mt-1 block h-5 max-w-[110px] rounded-sm border bg-background px-1 text-[10px] font-normal normal-case tracking-normal cursor-pointer outline-none',
          colFilter[ckey] === 'all' ? 'border-border text-muted-foreground' : 'border-[hsl(17_63%_47%)] text-foreground',
        )}
      >
        <option value="all">All</option>
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    )
  }

  if (tasks.length === 0) return <EmptyNote>Nothing matches the current filters.</EmptyNote>

  return (
    <section className={cn('overflow-x-auto', !bare && 'border border-border bg-card shadow-sm rounded-lg')}>
      {cfActive && (
        <div className="flex items-center gap-2 px-2.5 py-1.5 border-b border-border bg-accent/20 text-[11px] text-muted-foreground">
          <span>Column filters active — showing {rows.length} of {tasks.length}.</span>
          <button
            onClick={() => setColFilter({ area: 'all', category: 'all', priority: 'all', status: 'all' })}
            className="text-[hsl(17_63%_47%)] hover:underline font-medium"
          >
            Clear column filters
          </button>
        </div>
      )}
      <table className={cn('w-full border-collapse', compact ? 'text-[12px]' : 'text-[12.5px] min-w-[820px]')}>
        <thead className="border-b border-border bg-accent/30">
          <tr>
            <th className="px-1.5 py-2 w-7 align-top" />
            {onToggleSelect && <th className="px-2.5 py-2 w-8 align-top" />}
            {columns.map(k => (
              <th
                key={k}
                onClick={() => headerClick(k)}
                className={cn('px-2.5 py-2 text-left text-[10.5px] uppercase tracking-wide text-muted-foreground font-medium cursor-pointer select-none hover:text-foreground whitespace-nowrap align-top', compact && 'px-2 py-1.5')}
              >
                <span className="inline-flex items-center gap-1">
                  {SORT_LABELS[k]}
                  {sortKey === k && <ArrowUpDown className="h-2.5 w-2.5" />}
                </span>
                {!compact && k === 'area' && <HeaderFilter ckey="area" options={filterOpts.areas.map(a => ({ value: a.id, label: a.name }))} />}
                {!compact && k === 'category' && <HeaderFilter ckey="category" options={filterOpts.cats.map(c => ({ value: c.id, label: c.name }))} />}
                {!compact && k === 'priority' && <HeaderFilter ckey="priority" options={filterOpts.prios.map(p => ({ value: p, label: PRIORITY_LABELS[scheme][p] }))} />}
                {!compact && k === 'status' && <HeaderFilter ckey="status" options={filterOpts.stats.map(s => ({ value: s, label: STATUS_LABELS[s] }))} />}
              </th>
            ))}
            {!compact && <th className="px-2.5 py-2 text-right text-[10.5px] uppercase tracking-wide text-muted-foreground font-medium align-top">Actions</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map(t => {
            const area = state.areas.find(a => a.id === t.areaId)
            const project = state.projects.find(p => p.id === t.projectId)
            const category = state.categories.find(c => t.categoryIds.includes(c.id))
            const action = state.actions.find(a => (t.actionIds ?? []).includes(a.id))
            const done = t.status === 'done' || t.status === 'dropped'
            return (
              <tr
                key={t.id}
                draggable={!done}
                onDragStart={e => { e.dataTransfer.setData('text/task-id', t.id); e.dataTransfer.effectAllowed = 'move' }}
                className={cn('group border-b border-border/60 last:border-0 hover:bg-accent/40 transition-colors', !done && 'cursor-grab active:cursor-grabbing', selected?.has(t.id) && 'bg-[hsl(17_63%_47%_/_0.06)]')}
              >
                <td className="px-1.5 py-1.5 w-7">
                  <button
                    aria-label={done ? 'reopen' : 'complete'}
                    title={done ? 'Reopen' : 'Complete'}
                    onClick={() => (done ? qaReopen(t) : qaComplete(t))}
                    className={cn(
                      'h-[16px] w-[16px] rounded-full border flex items-center justify-center transition-all mx-auto',
                      done ? 'bg-primary border-primary text-primary-foreground hover:opacity-70' : 'border-[hsl(96_10%_13%_/_0.4)] hover:border-primary hover:scale-110',
                    )}
                  >
                    {done && <Check className="h-3 w-3" />}
                  </button>
                </td>
                {onToggleSelect && (
                  <td className="px-2.5 py-1.5">
                    <input
                      type="checkbox"
                      className="h-3.5 w-3.5 accent-[hsl(var(--primary))] cursor-pointer"
                      checked={!!selected?.has(t.id)}
                      onChange={() => onToggleSelect(t.id)}
                    />
                  </td>
                )}
                <td className="px-2.5 py-1.5 max-w-[260px]">
                  <button onClick={() => onOpen(t)} className={cn('truncate text-left hover:underline block w-full', done && 'line-through text-muted-foreground')}>{t.title}</button>
                </td>
                {!compact && <td className="px-2.5 py-1.5 text-muted-foreground whitespace-nowrap">{TYPE_LABELS[t.type]}</td>}
                {!hideAreaCol && (
                  <td className={cn('py-1.5 whitespace-nowrap', compact ? 'px-2' : 'px-2.5')}>
                    {area ? (
                      <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full shrink-0" style={{ background: area.color }} /><span className="truncate">{area.name}</span></span>
                    ) : <span className="text-muted-foreground">—</span>}
                  </td>
                )}
                {!compact && <td className="px-2.5 py-1.5 text-muted-foreground truncate max-w-[160px]">{project?.name ?? '—'}</td>}
                <td className={cn('py-1.5 text-muted-foreground truncate', compact ? 'px-2 max-w-[100px]' : 'px-2.5 max-w-[130px]')}>{category?.name ?? '—'}</td>
                {!compact && <td className="px-2.5 py-1.5 text-muted-foreground truncate max-w-[110px]">{action?.name ?? '—'}</td>}
                <td className={cn('py-1.5', compact ? 'px-2' : 'px-2.5')}><PriorityChip p={t.priority} /></td>
                {!compact && (
                  <td className="px-2.5 py-1.5">
                    <select
                      value={t.status}
                      onChange={e => {
                        const v = e.target.value as TaskStatus
                        updateTask(t.id, { status: v, waitingSince: v === 'waiting' ? today() : t.waitingSince }, `status → ${STATUS_LABELS[v]}`)
                      }}
                      className="h-6 text-[11px] border border-border rounded-sm bg-background px-1 text-muted-foreground hover:border-input hover:text-foreground cursor-pointer outline-none"
                    >
                      {(['inbox', 'next', 'in-progress', 'waiting', 'done', 'dropped'] as TaskStatus[])
                        .filter(s => (['next', 'in-progress', 'waiting'] as TaskStatus[]).includes(s) || s === t.status)
                        .map(s => (
                          <option key={s} value={s}>{STATUS_LABELS[s]}</option>
                        ))}
                    </select>
                  </td>
                )}
                <td className={cn('py-1.5 whitespace-nowrap', compact ? 'px-2' : 'px-2.5')}><DueChip due={t.due} /></td>
                {!compact && (
                  <td className="px-2 py-1.5 whitespace-nowrap text-right">
                    {/* Always-visible compact menu — a hover-only strip read as an empty column and
                        ran off the right edge. One narrow trigger holds due/move/delete, no overflow. */}
                    <div className="inline-flex items-center gap-1 justify-end">
                      <button title="Due today" onClick={() => qaDue(t, today(), 'Today')} className="h-6 px-1.5 text-[10.5px] rounded-sm border border-border bg-background hover:bg-accent text-muted-foreground hover:text-foreground opacity-60 group-hover:opacity-100 transition-opacity">Today</button>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button title="Task actions" className="h-6 w-6 inline-grid place-items-center rounded-sm border border-border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"><MoreHorizontal className="h-3.5 w-3.5" /></button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-48">
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger><CalendarClock className="h-3.5 w-3.5 mr-2" />Set due</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent>
                              {scheduleOptions().map(o => (
                                <DropdownMenuItem key={o.label} onClick={() => qaDue(t, addDays(today(), o.days), o.label)}>{o.label}</DropdownMenuItem>
                              ))}
                              <DropdownMenuItem onClick={() => { updateTask(t.id, { due: undefined }, 'due date cleared'); toast('Due date cleared') }}><span className="text-muted-foreground">Clear due date</span></DropdownMenuItem>
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <DropdownMenuSub>
                            <DropdownMenuSubTrigger><FolderKanban className="h-3.5 w-3.5 mr-2" />Move to</DropdownMenuSubTrigger>
                            <DropdownMenuSubContent className="max-h-80 overflow-y-auto">
                              <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">Area</DropdownMenuLabel>
                              {state.areas.filter(a => a.active).map(a => (
                                <DropdownMenuItem key={a.id} onClick={() => { updateTask(t.id, { areaId: a.id, projectId: undefined }, `moved to ${a.name}`); toast(`Moved to ${a.name}`) }}>
                                  <span className="h-2 w-2 rounded-full mr-2 shrink-0" style={{ background: a.color }} /><span className="truncate">{a.name}</span>
                                </DropdownMenuItem>
                              ))}
                              <DropdownMenuSeparator />
                              <DropdownMenuLabel className="text-[10px] uppercase tracking-wide text-muted-foreground">Project</DropdownMenuLabel>
                              <DropdownMenuItem onClick={() => { updateTask(t.id, { projectId: undefined }, 'removed from project'); toast('No project') }}><span className="text-muted-foreground">No project</span></DropdownMenuItem>
                              {state.projects.filter(p => p.kind !== 'label' && (p.status === 'active' || p.status === 'on-hold')).map(p => {
                                const pa = state.areas.find(a => a.id === p.areaId)
                                return (
                                  <DropdownMenuItem key={p.id} onClick={() => { updateTask(t.id, { projectId: p.id, areaId: p.areaId }, `moved to project ${p.name}`); toast(`Moved to ${p.name}`) }}>
                                    <span className="h-2 w-2 rounded-full mr-2 shrink-0" style={{ background: pa?.color }} /><span className="truncate">{p.name}</span>
                                  </DropdownMenuItem>
                                )
                              })}
                            </DropdownMenuSubContent>
                          </DropdownMenuSub>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem onClick={() => qaDelete(t)} className="text-[hsl(8_60%_41%)]"><Trash2 className="h-3.5 w-3.5 mr-2" />Delete</DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </td>
                )}
              </tr>
            )
          })}
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + 1 + (onToggleSelect ? 1 : 0) + (compact ? 0 : 1)} className="px-2.5 py-4 text-center text-[12px] text-muted-foreground italic">
                No tasks match the column filters.
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </section>
  )
}

// ================== Bulk import: template + preview + commit ==================

const TEMPLATE_COLUMNS = [
  'Title', 'Type', 'Area', 'Project', 'Priority', 'Status', 'Due date', 'Follow-up date',
  'Category', 'Action', 'Person', 'Vendor', 'Call about', 'Waiting on', 'Notes',
] as const

// Column indexes into TEMPLATE_COLUMNS that get a real in-cell dropdown, built from whatever's
// actually set up right now — areas, categories, people, vendors, projects — plus the fixed
// Type/Priority/Status enums. Anyone editing the sheet sees exactly the valid choices instead of
// having to remember them from an instructions row.
function taskTemplateDropdowns(state: ReturnType<typeof useStore>['state']): ColumnDropdown[] {
  const scheme = state.settings.priorityScheme
  return [
    { col: 1, values: ['todo', 'call', 'followup'] }, // Type
    { col: 2, values: state.areas.filter(a => a.active).map(a => a.name) }, // Area
    { col: 3, values: state.projects.filter(p => p.status === 'active' || p.status === 'on-hold').map(p => p.name) }, // Project
    { col: 4, values: (['P0', 'P1', 'P2', 'P3'] as Priority[]).map(p => PRIORITY_LABELS[scheme][p]) }, // Priority
    { col: 5, values: ['inbox', 'next', 'in-progress', 'waiting'] }, // Status (the literal values the importer accepts)
    { col: 8, values: state.categories.filter(c => c.active).map(c => c.name) }, // Category
    { col: 9, values: state.actions.filter(a => a.active).map(a => a.name) }, // Action
    { col: 10, values: state.people.map(p => p.name) }, // Person
    { col: 11, values: state.vendors.map(v => v.name) }, // Vendor
  ].filter(d => d.values.length > 0)
}

async function downloadTemplate(state: ReturnType<typeof useStore>['state']) {
  const areaNames = state.areas.filter(a => a.active).map(a => a.name).join(' | ')
  const rows = [
    [...TEMPLATE_COLUMNS],
    ['Book the hall', 'todo', state.areas[0]?.name ?? 'Family / Home', '', 'P1', 'next', '2026-08-01', '', 'Events', '', '', '', '', '', 'Any notes you like'],
    ['Call the plumber re boiler quote', 'call', state.areas[0]?.name ?? 'Family / Home', '', 'P2', 'next', '', '', '', 'Call', 'Mick Doyle', 'Mick Doyle Plumbing', 'Quote for new boiler', '', ''],
    ['Chase the caterer', 'followup', '', '', 'P1', 'waiting', '', '2026-08-05', '', 'Follow-up', '', '', '', 'Caterer', 'They owe us final menu'],
    ['— DELETE THIS ROW — allowed values → Type: todo | call | followup · Priority: P0 P1 P2 P3 (or High/Medium/Low/1-4) · Status: next | in-progress | waiting · Dates: YYYY-MM-DD · Areas: ' + areaNames, '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
  ]
  await downloadXlsxTemplateWithDropdowns('daybook-tasks-template.xlsx', 'Tasks', rows, taskTemplateDropdowns(state))
  toast.success('Template downloaded — Area/Project/Priority/Status/Category/Action/Person/Vendor are real dropdowns, built from what you have set up')
}

interface ParsedRow {
  task: Partial<Task> & { title: string }
  warnings: string[]
  // A Person name from the sheet that didn't match an existing contact — created (once) at commit
  // time and linked to the task, rather than being dropped.
  newPersonName?: string
}

function ImportTasksDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { state, addTask, addPerson } = useStore()
  const [parsed, setParsed] = useState<ParsedRow[] | null>(null)
  const [fileName, setFileName] = useState('')

  const byName = <T extends { name: string }>(list: T[], name: string): T | undefined =>
    name ? list.find(x => x.name.trim().toLowerCase() === name.trim().toLowerCase()) : undefined

  function handleFile(f: File) {
    setFileName(f.name)
    parseSpreadsheetFile(f).then(rows => {
      if (rows.length < 2) { toast.error('No data rows found — is this the filled template?'); return }
      const header = rows[0].map(h => h.trim().toLowerCase())
      const col = (name: string) => header.indexOf(name.toLowerCase())
      const iTitle = col('title')
      if (iTitle === -1) { toast.error('Missing "Title" column — start from the downloaded template'); return }
      const get = (r: string[], name: string) => { const i = col(name); return i === -1 ? '' : (r[i] ?? '').trim() }

      const out: ParsedRow[] = []
      for (const r of rows.slice(1)) {
        const title = (r[iTitle] ?? '').trim()
        if (!title || title.startsWith('— DELETE THIS ROW')) continue
        const warnings: string[] = []
        const typeRaw = get(r, 'type').toLowerCase()
        let type = (['todo', 'call', 'followup', 'follow-up'].includes(typeRaw) ? typeRaw.replace('follow-up', 'followup') : 'todo') as Task['type']
        if (typeRaw && type !== typeRaw && typeRaw !== 'follow-up') warnings.push(`type “${typeRaw}” → to-do`)
        const prRaw = get(r, 'priority').toLowerCase()
        const prMap: Record<string, Priority> = { 'p0': 'P0', 'p1': 'P1', 'p2': 'P2', 'p3': 'P3', 'urgent': 'P0', 'high': 'P1', 'medium': 'P2', 'low': 'P3', '1': 'P0', '2': 'P1', '3': 'P2', '4': 'P3' }
        const priority = prMap[prRaw] ?? 'P2'
        if (prRaw && !prMap[prRaw]) warnings.push(`priority “${prRaw}” → P2`)
        const stRaw = get(r, 'status').toLowerCase()
        const stMap: Record<string, Task['status']> = { 'next': 'next', 'in-progress': 'in-progress', 'in progress': 'in-progress', 'waiting': 'waiting', 'waiting on': 'waiting', 'inbox': 'inbox' }
        const status = stMap[stRaw] ?? 'next'
        if (stRaw && !stMap[stRaw]) warnings.push(`status “${stRaw}” → next`)
        const area = byName(state.areas.filter(a => a.active), get(r, 'area'))
        if (get(r, 'area') && !area) warnings.push(`area “${get(r, 'area')}” not found — left loose`)
        const project = byName(state.projects, get(r, 'project'))
        if (get(r, 'project') && !project) warnings.push(`project “${get(r, 'project')}” not found`)
        const category = byName(state.categories.filter(c => c.active), get(r, 'category'))
        if (get(r, 'category') && !category) warnings.push(`category “${get(r, 'category')}” not found`)
        const action = byName(state.actions.filter(a => a.active), get(r, 'action'))
        if (get(r, 'action') && !action) warnings.push(`action “${get(r, 'action')}” not found`)
        const person = byName(state.people, get(r, 'person'))
        // A person name that doesn't match an existing contact is no longer dropped — we create the
        // contact at commit time and link it. Flagged in the preview so it's not a surprise.
        const newPersonName = get(r, 'person') && !person ? get(r, 'person') : undefined
        if (newPersonName) warnings.push(`“${newPersonName}” will be added to Contacts`)
        const vendor = byName(state.vendors, get(r, 'vendor'))
        if (get(r, 'vendor') && !vendor) warnings.push(`vendor “${get(r, 'vendor')}” not found`)

        // An "action" of Call (on a to-do) really means "this is a call" — promote it to a call
        // type so it flows into the Calls list, which is driven by type, not by the action label.
        if (type === 'todo' && get(r, 'action').trim().toLowerCase() === 'call') {
          type = 'call'
          warnings.push('action “Call” → typed as a call (shows in Calls)')
        }

        const dateOk = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d)
        const dueRaw = get(r, 'due date')
        if (dueRaw && !dateOk(dueRaw)) warnings.push(`due “${dueRaw}” not YYYY-MM-DD — skipped`)
        const fu = get(r, 'follow-up date')
        if (fu && !dateOk(fu)) warnings.push(`follow-up “${fu}” not YYYY-MM-DD — skipped`)
        let due = dateOk(dueRaw) ? dueRaw : undefined

        // The Calls queue only surfaces a call once it has a contact AND a due date. So a call that
        // comes in with a person but no date gets today's date, so it lands in Calls straight away
        // instead of sitting silent. (Non-call tasks are never auto-dated.)
        if (type === 'call' && (person || newPersonName) && !due) {
          due = today()
          warnings.push('call with no date → due today so it appears in Calls')
        }

        out.push({
          warnings,
          newPersonName,
          task: {
            title, type, priority, status,
            areaId: project ? project.areaId : area?.id,
            projectId: project?.id,
            categoryIds: category ? [category.id] : [],
            actionIds: action ? [action.id] : undefined,
            personId: person?.id, vendorId: vendor?.id,
            due,
            followUp: dateOk(fu) ? fu : undefined,
            callAbout: get(r, 'call about') || undefined,
            waitingOn: get(r, 'waiting on') || undefined,
            notes: get(r, 'notes') || undefined,
            source: 'manual',
          },
        })
      }
      if (!out.length) { toast.error('No importable rows found'); return }
      setParsed(out)
    }).catch(() => toast.error('Couldn’t read that file — make sure it’s the .xlsx or .csv you exported/filled in'))
  }

  function commit() {
    if (!parsed) return
    // Create any brand-new contacts once (deduped by name, and re-checking existing people in case
    // one was added since parse), then link them to their tasks before creating the tasks.
    const created = new Map<string, string>() // lowercased name → new person id
    let newContacts = 0
    for (const p of parsed) {
      if (!p.newPersonName) continue
      const key = p.newPersonName.trim().toLowerCase()
      let id = created.get(key) ?? state.people.find(x => x.name.trim().toLowerCase() === key)?.id
      if (!id) { id = addPerson({ name: p.newPersonName.trim() }).id; newContacts++ }
      created.set(key, id)
      p.task.personId = id
    }
    for (const p of parsed) addTask(p.task)
    toast.success(`Imported ${parsed.length} task${parsed.length === 1 ? '' : 's'}${newContacts > 0 ? ` · ${newContacts} new contact${newContacts === 1 ? '' : 's'} added` : ''} — all in the audit trail`)
    setParsed(null); setFileName(''); onClose()
  }

  const warnCount = parsed?.filter(p => p.warnings.length).length ?? 0

  return (
    <Dialog open={open} onOpenChange={o => { if (!o) { setParsed(null); setFileName(''); onClose() } }}>
      <DialogContent className="sm:max-w-[640px] max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="font-display text-lg">Bulk import tasks</DialogTitle>
        </DialogHeader>
        {!parsed ? (
          <div className="grid grid-cols-1 gap-3">
            <div className="flex items-start gap-3 text-[13px]">
              <span className="font-display font-semibold text-muted-foreground">1</span>
              <div>
                Download the template — Area, Project, Priority, Status, Category, Action, Person and Vendor are real dropdowns built from what you've already set up, so you're picking from a list rather than retyping names.
                <div><Button size="sm" variant="outline" className="h-7 mt-1.5" onClick={() => downloadTemplate(state)}><Download className="h-3 w-3 mr-1.5" />Download template (.xlsx)</Button></div>
              </div>
            </div>
            <div className="flex items-start gap-3 text-[13px]">
              <span className="font-display font-semibold text-muted-foreground">2</span>
              <span>Fill it in Excel or Google Sheets — one task per row, only <b>Title</b> is required. Save it as .xlsx or .csv, either works.</span>
            </div>
            <div className="flex items-start gap-3 text-[13px]">
              <span className="font-display font-semibold text-muted-foreground">3</span>
              <div className="flex-1">
                Upload it — you'll get a preview before anything is created. Anything that doesn't match an existing area/project/category/vendor is flagged in the preview and imported anyway with that bit left blank; a Person who isn't a contact yet is created for you and linked. Nothing ever fails the whole row.
                <label className="mt-1.5 border border-dashed border-input rounded-sm p-5 text-center text-[13px] text-muted-foreground cursor-pointer hover:bg-accent/50 block">
                  {fileName || 'Click to choose your filled .xlsx or .csv'}
                  <input type="file" accept={SPREADSHEET_ACCEPT} className="hidden" onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
                </label>
              </div>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-2.5">
            <p className="text-[13px]">
              <b>{parsed.length}</b> tasks ready from <span className="text-muted-foreground">{fileName}</span>
              {warnCount > 0 && <span className="text-[hsl(28_60%_32%)]"> · {warnCount} with notes (imported anyway, minus the flagged bits)</span>}
            </p>
            <div className="border border-border max-h-[320px] overflow-y-auto">
              {parsed.map((p, i) => (
                <div key={i} className="px-3 py-1.5 border-b border-border/60 last:border-0 text-[12.5px]">
                  <div className="flex items-center gap-2">
                    <span className="font-medium truncate">{p.task.title}</span>
                    <span className="text-muted-foreground text-[11px] shrink-0">
                      {state.areas.find(a => a.id === p.task.areaId)?.name ?? 'no area'} · {p.task.priority} · {p.task.type}{p.task.due ? ` · due ${p.task.due}` : ''}
                    </span>
                  </div>
                  {p.warnings.length > 0 && <div className="text-[11px] text-[hsl(28_60%_32%)]">{p.warnings.join(' · ')}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={() => { setParsed(null); setFileName(''); onClose() }}>Cancel</Button>
          {parsed && <Button variant="outline" onClick={() => { setParsed(null); setFileName('') }}>Choose a different file</Button>}
          {parsed && <Button onClick={commit}>Import {parsed.length} tasks</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

