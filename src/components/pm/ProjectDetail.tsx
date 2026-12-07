import { useMemo, useState } from 'react'
import { toast } from 'sonner'
import { ArrowLeft, CalendarRange, Check, Copy, FolderOpen, GanttChartSquare, Kanban, LayoutList, Lightbulb, Link2, Loader2, Pencil, Plus, Printer, Sparkles, SlidersHorizontal, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { cn } from '@/lib/utils'
import { Project, ProjectIdea, Task, TaskStatus, PRIORITY_LABELS, STATUS_LABELS, fmtDate } from '@/lib/model'
import { useStore } from '@/lib/store'
import { projectStats, projectHealth, HEALTH_META } from '@/lib/projects'
import { printProject } from '@/lib/print'
import { useCloud } from '@/lib/cloud'
import { ProjectBoard } from '@/components/ProjectBoard'
import { TaskRow } from '@/components/tasks'
import { StatusBoard } from '@/components/pm/StatusBoard'
import { ProjectTimeline } from '@/components/pm/ProjectTimeline'
import { ProjectOverview } from '@/components/pm/ProjectOverview'
import { ProjectDocuments } from '@/components/pm/ProjectDocuments'

type Tab = 'overview' | 'ideas' | 'board' | 'phases' | 'timeline' | 'list' | 'documents'
const TABS: { id: Tab; label: string; icon: React.ReactNode }[] = [
  { id: 'overview', label: 'Overview', icon: <SlidersHorizontal className="h-3.5 w-3.5" /> },
  { id: 'ideas', label: 'Ideas', icon: <Lightbulb className="h-3.5 w-3.5" /> },
  { id: 'board', label: 'Board', icon: <Kanban className="h-3.5 w-3.5" /> },
  { id: 'phases', label: 'Phases', icon: <LayoutList className="h-3.5 w-3.5" /> },
  { id: 'timeline', label: 'Timeline', icon: <GanttChartSquare className="h-3.5 w-3.5" /> },
  { id: 'list', label: 'List', icon: <CalendarRange className="h-3.5 w-3.5" /> },
  { id: 'documents', label: 'Documents', icon: <FolderOpen className="h-3.5 w-3.5" /> },
]

/**
 * The single-project workspace. A rich header (status / owner / dates / health / progress) over a
 * set of views: Overview, a status Kanban, the phase board, a timeline, and a flat list. Every
 * mutation goes through the store; task open/add is delegated up so the page owns the dialogs.
 */
export function ProjectDetail({ projectId, onBack, onOpenTask, onAddTask, onArchivedWithTasks }: {
  projectId: string
  onBack: () => void
  onOpenTask: (t: Task) => void
  onAddTask: (opts: { milestoneId?: string; status?: TaskStatus }) => void
  onArchivedWithTasks: (info: { id: string; name: string; count: number }) => void
}) {
  const { state, updateProject, updateTask, completeTask, addProjectIdea, addBrainstormedIdeas, updateProjectIdea, deleteProjectIdea, convertProjectIdeaToTask } = useStore()
  const cloud = useCloud()
  const project = state.projects.find(p => p.id === projectId)
  const [tab, setTab] = useState<Tab>('overview')
  const [editing, setEditing] = useState(false)
  const [sharing, setSharing] = useState(false)

  const stats = useMemo(() => project ? projectStats(state, project.id) : null, [state, project])
  if (!project || !stats) return null
  const area = state.areas.find(a => a.id === project.areaId)
  const health = projectHealth(state, project, stats)
  const hm = HEALTH_META[health]
  const scheme = state.settings.priorityScheme

  const setStatus = (v: Project['status']) => {
    updateProject(project.id, { status: v })
    toast(`Project → ${v}`)
    if (v === 'archived') {
      const linked = state.tasks.filter(t => t.projectId === project.id).length
      if (linked > 0) onArchivedWithTasks({ id: project.id, name: project.name, count: linked })
    }
  }
  const moveStatus = (taskId: string, status: TaskStatus) => {
    if (status === 'done') completeTask(taskId)
    else updateTask(taskId, { status, completedAt: undefined })
  }

  return (
    <div className="grid grid-cols-1 gap-4">
      {/* ---- Header ---- */}
      <div>
        <button onClick={onBack} className="inline-flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" />All projects
        </button>

        <div className="mt-2 flex flex-wrap items-start gap-x-4 gap-y-3">
          {/* Full width on a phone so the title isn't squeezed into a sliver beside the controls;
              side-by-side from sm up. */}
          <div className="min-w-0 w-full sm:w-auto sm:flex-1">
            <div className="flex items-center gap-2.5 flex-wrap">
              {area && <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: area.color }} />}
              <h1 className="font-display text-2xl font-semibold leading-tight">{project.name}</h1>
              <span className="inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold" style={{ background: hm.bg, color: hm.text, border: `1px solid ${hm.border}` }}>
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: hm.dot }} />{hm.label}
              </span>
              <button onClick={() => setEditing(true)} title="Edit project details" className="ml-1 grid place-items-center h-6 w-6 rounded-sm text-muted-foreground hover:bg-accent hover:text-foreground"><Pencil className="h-3.5 w-3.5" /></button>
              <button onClick={() => setSharing(true)} title="Share a read-only link to this project (no Daybook account needed)" className="inline-flex items-center gap-1.5 h-7 rounded-md border border-border bg-card px-2.5 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"><Link2 className="h-3.5 w-3.5" />Share</button>
              <button onClick={async () => { toast('Preparing the report…'); if (!(await printProject(state, project))) toast.error('Couldn’t open the print view.') }} title="Generate a printable PDF report of this project" className="inline-flex items-center gap-1.5 h-7 rounded-md border border-primary/30 bg-primary/10 px-2.5 text-[12px] font-medium text-primary hover:bg-primary hover:text-primary-foreground transition-colors"><Printer className="h-3.5 w-3.5" />PDF report</button>
            </div>
            {project.outcome && <p className="text-[13.5px] text-muted-foreground mt-1 italic">Goal: {project.outcome}</p>}
            {/* progress + counts */}
            <div className="mt-2.5 flex items-center gap-3 max-w-lg">
              <div className="flex-1 h-2 bg-muted rounded-sm overflow-hidden">
                <div className="h-full rounded-sm transition-all" style={{ width: `${stats.pct}%`, background: 'hsl(152 25% 40%)' }} />
              </div>
              <span className="text-[12px] tabular text-muted-foreground shrink-0">{stats.done}/{stats.total} · {stats.pct}%</span>
            </div>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted-foreground tabular">
              <span>{stats.open} open</span>
              {stats.inProgress > 0 && <span>{stats.inProgress} in progress</span>}
              {stats.overdue > 0 && <span className="text-[hsl(8_60%_41%)] font-semibold">{stats.overdue} overdue</span>}
              {stats.blocked > 0 && <span className="text-[hsl(30_60%_34%)] font-semibold">{stats.blocked} blocked</span>}
              {stats.phases > 0 && <span>{stats.phasesDone}/{stats.phases} phases</span>}
            </div>
          </div>

          {/* Controls — full width below the title on a phone, inline from sm up. */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 w-full sm:w-auto shrink-0">
            <Field label="Status">
              <Select value={project.status} onValueChange={v => setStatus(v as Project['status'])}>
                <SelectTrigger className="h-8 w-full bg-card text-[12px]"><SelectValue /></SelectTrigger>
                <SelectContent>{(['active', 'on-hold', 'done', 'archived'] as const).map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Priority">
              <Select value={project.priority} onValueChange={v => updateProject(project.id, { priority: v as Project['priority'] })}>
                <SelectTrigger className="h-8 w-full bg-card text-[12px]"><SelectValue /></SelectTrigger>
                <SelectContent>{(['P0', 'P1', 'P2', 'P3'] as const).map(p => <SelectItem key={p} value={p}>{PRIORITY_LABELS[scheme][p]}</SelectItem>)}</SelectContent>
              </Select>
            </Field>
            <Field label="Owner">
              {/* Owner is chosen from the project's OWN users (set up in Overview → Team), not the
                  global contacts list. Add people on the Team panel first, then pick one here. */}
              <Select value={project.ownerMemberId ?? 'none'} onValueChange={v => updateProject(project.id, { ownerMemberId: v === 'none' ? undefined : v })}>
                <SelectTrigger className="h-8 w-full bg-card text-[12px]"><SelectValue placeholder="—" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">No owner</SelectItem>
                  {(project.members ?? []).map(m => <SelectItem key={m.id} value={m.id}>{m.name}</SelectItem>)}
                  {(project.members ?? []).length === 0 && <div className="px-2 py-1.5 text-[11.5px] text-muted-foreground">Add users on the Team panel first</div>}
                </SelectContent>
              </Select>
            </Field>
            <Field label="Target date">
              <Input type="date" value={project.due ?? ''} onChange={e => updateProject(project.id, { due: e.target.value || undefined })} className="h-8 w-full bg-card text-[12px]" />
            </Field>
          </div>
        </div>
      </div>

      {/* ---- Tabs + add ---- */}
      <div className="flex items-center gap-2 border-b border-border -mb-1 flex-wrap">
        {/* overflow-x-auto implicitly turns on overflow-y:auto (CSS spec), which shows a spurious
            vertical scrollbar behind the tab icons — pin overflow-y hidden and hide the x-scrollbar. */}
        <div className="flex items-center gap-1 overflow-x-auto overflow-y-hidden [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          {TABS.map(t => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={cn(
                'inline-flex items-center gap-1.5 px-3 py-2 text-[12.5px] border-b-2 -mb-px transition-colors whitespace-nowrap',
                tab === t.id ? 'border-primary text-foreground font-semibold' : 'border-transparent text-muted-foreground hover:text-foreground',
              )}
            >
              {t.icon}{t.label}
            </button>
          ))}
        </div>
        {tab !== 'documents' && tab !== 'ideas' && <Button size="sm" className="h-8 ml-auto shrink-0 mb-1" onClick={() => onAddTask({})}><Plus className="h-3.5 w-3.5 mr-1" />Task</Button>}
      </div>

      {/* ---- Body ---- */}
      {tab === 'overview' && (
        <ProjectOverview
          projectId={project.id}
          onOpenTask={onOpenTask}
          onSaveNotes={notes => updateProject(project.id, { notes })}
          onGoto={t => setTab(t as Tab)}
        />
      )}
      {tab === 'board' && (
        <StatusBoard projectId={project.id} onOpen={onOpenTask} onMove={moveStatus} onAddTask={status => onAddTask({ status })} />
      )}
      {tab === 'phases' && (
        <ProjectBoard project={project} onOpenTask={onOpenTask} onAddTask={milestoneId => onAddTask({ milestoneId })} />
      )}
      {tab === 'timeline' && (
        <div className="border border-border bg-card rounded-lg p-3 shadow-sm overflow-hidden">
          <ProjectTimeline projectId={project.id} onOpenTask={onOpenTask} />
        </div>
      )}
      {tab === 'ideas' && (
        <IdeasPanel
          ideas={project.ideas ?? []}
          onAdd={text => addProjectIdea(project.id, text)}
          onEdit={(id, text) => updateProjectIdea(project.id, id, text)}
          onDelete={id => deleteProjectIdea(project.id, id)}
          onMakeTask={id => { const t = convertProjectIdeaToTask(project.id, id); if (t) toast.success(`Made “${t.title}” a task`) }}
          onBrainstorm={async idea => {
            if (!cloud) { toast('Brainstorm needs a signed-in account (it calls the AI backend).'); return }
            const r = await cloud.brainstormIdea(idea.text, { project: project.name, outcome: project.outcome })
            if (r.error) { toast.error(r.error); return }
            const got = (r.ideas ?? []).filter(Boolean)
            addBrainstormedIdeas(project.id, idea.id, got)
            toast.success(got.length ? `Added ${got.length} follow-on idea${got.length > 1 ? 's' : ''} under “${idea.text.slice(0, 30)}${idea.text.length > 30 ? '…' : ''}”` : 'No ideas came back — try again')
          }}
        />
      )}
      {tab === 'list' && <ProjectTaskList projectId={project.id} onOpenTask={onOpenTask} />}
      {tab === 'documents' && <ProjectDocuments project={project} />}

      <ProjectSettingsDialog project={project} open={editing} onClose={() => setEditing(false)} onConverted={onBack} />
      <ShareProjectDialog project={project} open={sharing} onClose={() => setSharing(false)} />
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1">
      <span className="text-[10px] uppercase tracking-[0.06em] text-muted-foreground">{label}</span>
      {children}
    </label>
  )
}

// A flat, sortable list of the project's tasks — reuses the full-feature TaskRow so every row keeps
// its actions (status, reassign, the To-Do pin, etc.). Done tasks sink to the bottom.
type ListSort = 'due' | 'priority' | 'status' | 'phase' | 'name'
// Per-project brainstorm pad: jot ideas fast, then promote each to a task, or delete it. Leaving an
// idea here (no action) is the "keep as idea" case — it stays out of the task board until promoted.
function IdeasPanel({ ideas, onAdd, onEdit, onDelete, onMakeTask, onBrainstorm }: {
  ideas: ProjectIdea[]
  onAdd: (text: string) => void
  onEdit: (id: string, text: string) => void
  onDelete: (id: string) => void
  onMakeTask: (id: string) => void
  onBrainstorm: (idea: ProjectIdea) => Promise<void>
}) {
  const [text, setText] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const add = () => { const t = text.trim(); if (!t) return; onAdd(t); setText('') }
  const brainstorm = async (i: ProjectIdea) => { setBusyId(i.id); try { await onBrainstorm(i) } finally { setBusyId(null) } }

  // Flatten the parent/child tree into a depth-annotated list so brainstormed follow-ons render
  // indented under the idea they came from, in order. Orphans (parent removed) fall back to top level.
  const childrenOf = (id: string) => ideas.filter(i => i.parentId === id)
  const flat: { idea: ProjectIdea; depth: number }[] = []
  const seen = new Set<string>()
  const walk = (i: ProjectIdea, depth: number) => { flat.push({ idea: i, depth }); seen.add(i.id); childrenOf(i.id).forEach(c => walk(c, depth + 1)) }
  ideas.filter(i => !i.parentId).forEach(i => walk(i, 0))
  ideas.forEach(i => { if (!seen.has(i.id)) walk(i, 0) })

  return (
    <div className="border border-border bg-card rounded-lg p-3 shadow-sm grid gap-3">
      <div className="flex items-start gap-2">
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); add() } }}
          placeholder="Jot an idea for this project… (Enter to add, Shift+Enter for a new line)"
          rows={2}
          className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-[13px] outline-none focus:border-primary resize-y"
        />
        <Button size="sm" className="h-8 shrink-0" onClick={add}><Plus className="h-3.5 w-3.5 mr-1" />Add idea</Button>
      </div>
      {flat.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground italic">No ideas yet — dump them here first, then turn the good ones into tasks.</p>
      ) : (
        <ul className="grid gap-1.5">
          {flat.map(({ idea: i, depth }) => {
            const childCount = depth === 0 ? childrenOf(i.id).length : 0
            return (
              <li
                key={i.id}
                style={depth ? { marginLeft: depth * 20 } : undefined}
                className={`group flex items-start gap-2 rounded-md border px-2.5 py-1.5 ${depth ? 'border-border/50 bg-background/60' : 'border-border/70 bg-background'}`}
              >
                {depth ? (
                  <span className="mt-0.5 shrink-0 text-[12px] leading-none text-muted-foreground" aria-hidden>↳</span>
                ) : (
                  <Lightbulb className="h-3.5 w-3.5 mt-1 shrink-0 text-[hsl(40_80%_45%)]" />
                )}
                {/* Editable in place — click the text and edit; it saves when you click away. */}
                <input
                  key={i.id}
                  defaultValue={i.text}
                  onBlur={e => { const v = e.target.value.trim(); if (v && v !== i.text) onEdit(i.id, v); else e.target.value = i.text }}
                  onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); (e.target as HTMLInputElement).blur() } }}
                  className={`flex-1 min-w-0 bg-transparent leading-snug outline-none focus:border-b focus:border-primary ${depth ? 'text-[12.5px]' : 'text-[13px]'}`}
                />
                <button onClick={() => brainstorm(i)} disabled={!!busyId} title="Brainstorm — expand this idea into several follow-on ideas nested under it" className="shrink-0 inline-flex items-center gap-1 rounded-sm border border-[hsl(265_50%_55%)]/40 bg-[hsl(265_50%_55%)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[hsl(265_45%_45%)] hover:bg-[hsl(265_50%_55%)] hover:text-white transition-colors disabled:opacity-50">
                  {busyId === i.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}Brainstorm
                </button>
                <button onClick={() => onMakeTask(i.id)} title={childCount ? `Make a task — its ${childCount} follow-on idea${childCount > 1 ? 's' : ''} come in as sub-items` : 'Turn this idea into a task on this project'} className="shrink-0 inline-flex items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-foreground transition-colors">
                  <Plus className="h-3 w-3" />Task{childCount ? ` +${childCount}` : ''}
                </button>
                <button onClick={() => onDelete(i.id)} title={childCount ? 'Delete this idea and its follow-ons' : 'Delete this idea'} className="shrink-0 mt-0.5 text-muted-foreground hover:text-[hsl(8_60%_45%)] transition-colors">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">Click an idea to edit it. <b>Brainstorm</b> nests follow-on ideas under it; <b>Task</b> promotes it — and a parent’s follow-ons come along as the task’s sub-items. Ideas stay separate from tasks until you promote them.</p>
    </div>
  )
}

function ProjectTaskList({ projectId, onOpenTask }: { projectId: string; onOpenTask: (t: Task) => void }) {
  const { state } = useStore()
  const [sort, setSort] = useState<ListSort>('due')
  const tasks = state.tasks.filter(t => t.projectId === projectId && !t.parentId)
  const prioOrder: Record<string, number> = { P0: 0, P1: 1, P2: 2, P3: 3 }
  const statusOrder: Record<string, number> = { 'in-progress': 0, next: 1, waiting: 2, inbox: 3, done: 4, dropped: 5 }
  const milestoneName = (id?: string) => state.milestones.find(m => m.id === id)?.name ?? '~'
  const closed = (t: Task) => t.status === 'done' || t.status === 'dropped'
  const sorted = [...tasks].sort((a, b) => {
    if (closed(a) !== closed(b)) return closed(a) ? 1 : -1
    switch (sort) {
      case 'due': return (a.due ?? '9999').localeCompare(b.due ?? '9999')
      case 'priority': return (prioOrder[a.priority] ?? 9) - (prioOrder[b.priority] ?? 9)
      case 'status': return (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9)
      case 'phase': return milestoneName(a.milestoneId).localeCompare(milestoneName(b.milestoneId))
      case 'name': return a.title.localeCompare(b.title)
    }
  })
  return (
    <div className="grid gap-2">
      <div className="flex items-center gap-2">
        <span className="text-[11.5px] text-muted-foreground">{tasks.length} task{tasks.length === 1 ? '' : 's'}</span>
        <select value={sort} onChange={e => setSort(e.target.value as ListSort)} className="ml-auto h-8 rounded-md border border-border bg-card px-2 text-[12px] text-muted-foreground cursor-pointer outline-none">
          <option value="due">Sort: Due date</option>
          <option value="priority">Sort: Priority</option>
          <option value="status">Sort: Status</option>
          <option value="phase">Sort: Phase</option>
          <option value="name">Sort: Name</option>
        </select>
      </div>
      <div className="border border-border bg-card rounded-lg shadow-sm divide-y divide-border/60 overflow-hidden">
        {sorted.length === 0 && <p className="px-4 py-6 text-[12.5px] text-muted-foreground italic text-center">No tasks yet — add one with the Task button.</p>}
        {sorted.map(t => <TaskRow key={t.id} task={t} showArea={false} onOpen={onOpenTask} />)}
      </div>
    </div>
  )
}

// Public, no-login share link for the whole project (Phase 1 of inviting someone without Daybook).
// Creates/copies a /share/project/<token> URL that opens a read-only view of just this project.
function ShareProjectDialog({ project, open, onClose }: { project: Project; open: boolean; onClose: () => void }) {
  const cloud = useCloud()
  const { updateProject } = useStore()
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(false)
  const token = project.share?.token
  const link = token ? `${window.location.origin}/share/project/${token}` : ''

  async function create() {
    if (!cloud) return
    setBusy(true)
    const { token: t, error } = await cloud.shareProject(project.id)
    setBusy(false)
    if (error || !t) { toast.error(error ?? 'Couldn’t create the link'); return }
    updateProject(project.id, { share: { token: t, createdAt: new Date().toISOString() } })
    toast.success('Share link ready')
  }
  async function revoke() {
    if (!cloud || !token) return
    setBusy(true)
    await cloud.revokeProjectShare(token)
    setBusy(false)
    updateProject(project.id, { share: undefined })
    toast('Link turned off')
  }
  function copy() {
    navigator.clipboard?.writeText(link).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) })
  }

  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-[480px]">
        <DialogHeader><DialogTitle className="font-display text-lg">Share “{project.name}”</DialogTitle></DialogHeader>
        {!cloud ? (
          <p className="text-[13px] text-muted-foreground">Sign in to a real account to create a shareable link.</p>
        ) : !token ? (
          <div className="grid gap-3">
            <p className="text-[13px] text-muted-foreground">
              Create a link anyone can open — <b className="text-foreground">no Daybook account needed</b>. They see a clean,
              <b className="text-foreground"> read-only</b> view of this project: progress, phases and tasks, the team, documents and notes.
              It stays live, so it always shows the current state. You can turn it off any time.
            </p>
            <Button onClick={create} disabled={busy} className="justify-self-start">
              {busy ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Link2 className="h-4 w-4 mr-1.5" />}Create share link
            </Button>
          </div>
        ) : (
          <div className="grid gap-3">
            <p className="text-[13px] text-muted-foreground">Anyone with this link can view the project (read-only, no login):</p>
            <div className="flex items-center gap-2">
              <Input readOnly value={link} onFocus={e => e.currentTarget.select()} className="text-[12.5px]" />
              <Button variant="outline" onClick={copy} className="shrink-0">
                {copied ? <Check className="h-4 w-4 mr-1.5 text-[hsl(152_35%_38%)]" /> : <Copy className="h-4 w-4 mr-1.5" />}{copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
            <div className="flex items-center gap-2 pt-1">
              <a href={link} target="_blank" rel="noopener noreferrer" className="text-[12.5px] text-primary hover:underline">Open preview →</a>
              <button onClick={revoke} disabled={busy} className="ml-auto text-[12px] text-[hsl(8_60%_45%)] hover:underline">Turn off this link</button>
            </div>
          </div>
        )}
        <DialogFooter><Button variant="ghost" onClick={onClose}>Done</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// Name / outcome / area / start date. The header handles status, priority, owner and target date
// inline; this covers the rest without cluttering the top bar.
function ProjectSettingsDialog({ project, open, onClose, onConverted }: { project: Project; open: boolean; onClose: () => void; onConverted?: () => void }) {
  const { state, updateProject, removeProject } = useStore()
  const [name, setName] = useState(project.name)
  const [outcome, setOutcome] = useState(project.outcome)
  const [areaId, setAreaId] = useState(project.areaId)
  const [start, setStart] = useState(project.start ?? '')
  const [confirmDel, setConfirmDel] = useState(false)
  const linkedTasks = state.tasks.filter(t => t.projectId === project.id).length
  // reseed when opening a different project
  const key = project.id + (open ? '1' : '0')
  useMemo(() => { if (open) { setName(project.name); setOutcome(project.outcome); setAreaId(project.areaId); setStart(project.start ?? ''); setConfirmDel(false) } }, [key]) // eslint-disable-line react-hooks/exhaustive-deps

  const save = () => {
    if (!name.trim()) { toast.error('Name is required'); return }
    updateProject(project.id, { name: name.trim(), outcome: outcome.trim(), areaId, start: start || undefined })
    toast.success('Project updated')
    onClose()
  }
  return (
    <Dialog open={open} onOpenChange={o => !o && onClose()}>
      <DialogContent className="sm:max-w-[440px]">
        <DialogHeader><DialogTitle className="font-display text-lg">Edit project</DialogTitle></DialogHeader>
        <div className="grid grid-cols-1 gap-3">
          <div className="grid gap-1.5"><Label className="text-xs">Name</Label><Input value={name} onChange={e => setName(e.target.value)} /></div>
          <div className="grid gap-1.5"><Label className="text-xs">Desired outcome — the finish line</Label><Input value={outcome} onChange={e => setOutcome(e.target.value)} /></div>
          <div className="grid grid-cols-2 gap-3">
            <div className="grid gap-1.5">
              <Label className="text-xs">Area</Label>
              <Select value={areaId} onValueChange={setAreaId}>
                <SelectTrigger className="h-9"><SelectValue /></SelectTrigger>
                <SelectContent>{state.areas.filter(a => a.active).map(a => <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="grid gap-1.5"><Label className="text-xs">Start date</Label><Input type="date" value={start} onChange={e => setStart(e.target.value)} /></div>
          </div>
        </div>
        <div className="mt-1 rounded-md border border-border bg-muted/30 px-3 py-2 flex items-center gap-2">
          <span className="text-[11.5px] text-muted-foreground flex-1">Not really a project? <b className="font-semibold text-foreground/80">Convert to a label</b> — it leaves the Projects page and just groups its tasks (which return to your to-do list).</span>
          <Button variant="outline" size="sm" className="h-7 shrink-0" onClick={() => { updateProject(project.id, { kind: 'label' }); toast.success(`“${project.name}” is now a label`); onClose(); onConverted?.() }}>Convert to label</Button>
        </div>
        <div className="rounded-md border border-[hsl(8_60%_41%)]/30 bg-[hsl(8_60%_41%)]/5 px-3 py-2">
          {!confirmDel ? (
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] text-muted-foreground flex-1">Delete this {project.kind === 'label' ? 'label' : 'project'} entirely. {linkedTasks > 0 ? <>Its {linkedTasks} {linkedTasks === 1 ? 'task returns' : 'tasks return'} to your to-do list — they’re not deleted.</> : 'It has no tasks attached.'}</span>
              <Button variant="ghost" size="sm" className="h-7 shrink-0 text-[hsl(8_60%_41%)] hover:text-[hsl(8_60%_36%)] hover:bg-[hsl(8_60%_41%)]/10" onClick={() => setConfirmDel(true)}>Delete</Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-[11.5px] text-foreground/80 flex-1">Delete “{project.name}” for good?</span>
              <Button variant="outline" size="sm" className="h-7 shrink-0" onClick={() => setConfirmDel(false)}>Cancel</Button>
              <Button size="sm" className="h-7 shrink-0 bg-[hsl(8_60%_41%)] hover:bg-[hsl(8_60%_36%)] text-[hsl(45_50%_96%)]" onClick={() => { removeProject(project.id); toast.success(`Deleted “${project.name}”`); onClose(); onConverted?.() }}>Delete</Button>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button onClick={save}>Save</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
