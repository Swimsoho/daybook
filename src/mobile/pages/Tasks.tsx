import { useState } from 'react';
import { toast } from 'sonner';
import { Phone, MoreHorizontal, PlusCircle } from 'lucide-react';
import { useStore, subtasksOf } from '@/lib/store';
import { PRIORITY_STYLES } from '@/mobile/lib/colors';
import {
  areaOf,
  byPriorityThenDue,
  dueLabel,
  isDueToday,
  isOverdue,
  openTasks,
} from '@/mobile/lib/select';
import { today, addDays } from '@/lib/model';
import type { TabId } from '@/mobile/lib/types';
import type { AppState, Task } from '@/lib/model';

// Mobile Tasks, in the Daybook-mobile (Stitch) layout: a stat strip, a view switcher
// (Today / Week / By area / Attention), area filter chips, inline quick-add, and grouped task
// cards with inline → Today / → Tom actions. A view over the same store the desktop uses.

type View = 'today' | 'week' | 'area' | 'attention';

export function Tasks({
  onOpenTask,
  onNav,
}: {
  onOpenTask: (id: string) => void;
  onNav?: (tab: TabId) => void;
}) {
  const { state, addTask, completeTask, updateTask, snoozeTask } = useStore();
  const [view, setView] = useState<View>('today');
  const [area, setArea] = useState<string>('all');
  const [callsOnly, setCallsOnly] = useState(false);
  const [draft, setDraft] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const base = openTasks(state);
  const openCount = base.length;
  const overdueCount = base.filter(isOverdue).length;
  const callCount = base.filter((t) => t.type === 'call').length;

  const areas = state.areas.filter((a) => a.active);
  const weekEnd = addDays(today(), 7);

  let set = area === 'all' ? base : base.filter((t) => t.areaId === area);
  if (callsOnly) set = set.filter((t) => t.type === 'call');
  if (view === 'today') set = set.filter((t) => isOverdue(t) || isDueToday(t));
  else if (view === 'week') set = set.filter((t) => !!t.due && t.due <= weekEnd);
  else if (view === 'attention') set = set.filter((t) => isOverdue(t) || t.status === 'waiting');

  const groups: { label: string; tone?: 'error' | 'waiting'; items: Task[] }[] = [];
  if (view === 'area') {
    for (const a of areas) {
      const items = set.filter((t) => t.areaId === a.id).sort(byPriorityThenDue);
      if (items.length) groups.push({ label: a.name, items });
    }
    const noArea = set.filter((t) => !t.areaId).sort(byPriorityThenDue);
    if (noArea.length) groups.push({ label: 'No area', items: noArea });
  } else {
    const overdue = set.filter(isOverdue).sort(byPriorityThenDue);
    const waiting = set.filter((t) => t.status === 'waiting' && !isOverdue(t)).sort(byPriorityThenDue);
    const next = set.filter((t) => !isOverdue(t) && t.status !== 'waiting').sort(byPriorityThenDue);
    if (overdue.length) groups.push({ label: 'Overdue', tone: 'error', items: overdue });
    if (next.length) groups.push({ label: view === 'week' ? 'This week' : 'Next', items: next });
    if (waiting.length) groups.push({ label: 'Waiting on', tone: 'waiting', items: waiting });
  }

  function quickAdd() {
    const v = draft.trim();
    if (!v) return;
    const isCall = /^c:\s*/i.test(v);
    const title = v.replace(/^[ct]:\s*/i, '').trim() || v;
    addTask({
      title,
      areaId: area === 'all' ? undefined : area,
      type: isCall ? 'call' : 'todo',
      status: 'next',
      priority: 'P2',
      due: today(),
      source: 'manual',
    });
    setDraft('');
    toast.success('Task added to Today');
  }

  function complete(t: Task) {
    const prev = t.status;
    completeTask(t.id);
    toast.success('Done', {
      action: { label: 'Undo', onClick: () => updateTask(t.id, { status: prev, completedAt: undefined }, 'undo complete') },
      duration: 5000,
    });
  }

  const VIEWS: [View, string][] = [
    ['today', 'Today'],
    ['week', 'Week'],
    ['area', 'By area'],
    ['attention', 'Attention'],
  ];

  return (
    <div className="flex flex-col gap-3">
      {/* Stat strip */}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Open" value={openCount} active={!callsOnly && view !== 'attention'} onClick={() => { setView('today'); setCallsOnly(false); }} />
        <Stat label="Overdue" value={overdueCount} tone="danger" onClick={() => { setView('attention'); setCallsOnly(false); }} />
        <Stat label="Calls" value={callCount} tone="warn" active={callsOnly} onClick={() => setCallsOnly((c) => !c)} />
      </div>

      {/* View switcher */}
      <div className="grid grid-cols-4 gap-1 rounded border border-border bg-secondary p-1">
        {VIEWS.map(([v, label]) => (
          <button
            key={v}
            type="button"
            onClick={() => setView(v)}
            className={
              'rounded-sm px-1.5 py-1 text-[12px] font-medium transition-colors ' +
              (view === v ? 'bg-card text-primary shadow-sm' : 'text-muted-foreground')
            }
          >
            {label}
          </button>
        ))}
      </div>

      {/* Area chips */}
      <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
        <Chip active={area === 'all'} onClick={() => setArea('all')}>All areas</Chip>
        {areas.map((a) => (
          <Chip key={a.id} active={area === a.id} onClick={() => setArea(a.id)} dot={a.color}>
            {a.name}
          </Chip>
        ))}
      </div>

      {/* Quick add */}
      <label className="flex items-center gap-2 rounded border border-border bg-card px-3 py-2 focus-within:border-primary">
        <PlusCircle className="h-[18px] w-[18px] shrink-0 text-primary" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && quickAdd()}
          placeholder="Quick add task… (Enter to file)"
          className="w-full border-0 bg-transparent p-0 text-[14px] outline-none placeholder:text-muted-foreground"
        />
      </label>

      {/* Groups */}
      {groups.length === 0 ? (
        <p className="rounded border border-border bg-card px-3 py-6 text-center text-[13px] text-muted-foreground">
          Nothing here. Tap Capture or quick-add above.
        </p>
      ) : (
        groups.map((g) => (
          <section key={g.label} className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between px-0.5">
              <h2
                className="text-[13px] font-medium"
                style={{
                  color:
                    g.tone === 'error'
                      ? 'hsl(var(--destructive))'
                      : g.tone === 'waiting'
                        ? 'hsl(28 60% 35%)'
                        : 'hsl(var(--muted-foreground))',
                }}
              >
                {g.label}
              </h2>
              <span className="m-mono text-[11px] text-muted-foreground">{g.items.length}</span>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded border border-border bg-card">
              {g.items.map((t) => (
                <Row
                  key={t.id}
                  task={t}
                  state={state}
                  expanded={!!expanded[t.id]}
                  onOpen={() => onOpenTask(t.id)}
                  onComplete={() => complete(t)}
                  onToday={() => { updateTask(t.id, { due: today() }, 'due → Today'); toast.success('Moved to Today'); }}
                  onTomorrow={() => { snoozeTask(t.id, 1); toast.success('Snoozed to tomorrow'); }}
                  onToggleSub={() => setExpanded((e) => ({ ...e, [t.id]: !e[t.id] }))}
                />
              ))}
            </ul>
          </section>
        ))
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  tone?: 'danger' | 'warn';
  active?: boolean;
  onClick?: () => void;
}) {
  const bg =
    tone === 'danger'
      ? 'hsl(var(--destructive) / 0.1)'
      : tone === 'warn'
        ? 'hsl(28 70% 45% / 0.12)'
        : 'hsl(var(--card))';
  const val =
    tone === 'danger' ? 'hsl(var(--destructive))' : tone === 'warn' ? 'hsl(28 65% 35%)' : 'hsl(var(--foreground))';
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: bg }}
      className={
        'flex items-center justify-between rounded border px-2.5 py-1.5 text-left active:opacity-80 ' +
        (active ? 'border-primary' : 'border-border')
      }
    >
      <span className="text-[11px] font-medium uppercase tracking-[0.03em] text-muted-foreground">{label}</span>
      <span className="m-mono text-[13px] font-semibold" style={{ color: val }}>
        {value}
      </span>
    </button>
  );
}

function Chip({
  active,
  dot,
  onClick,
  children,
}: {
  active: boolean;
  dot?: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'inline-flex shrink-0 items-center gap-1.5 rounded border px-2.5 py-1 text-[12px] font-medium transition-colors ' +
        (active ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-card text-muted-foreground')
      }
    >
      {dot && !active ? <span className="h-2 w-2 rounded-full" style={{ background: dot }} /> : null}
      {children}
    </button>
  );
}

function Row({
  task,
  state,
  expanded,
  onOpen,
  onComplete,
  onToday,
  onTomorrow,
  onToggleSub,
}: {
  task: Task;
  state: AppState;
  expanded: boolean;
  onOpen: () => void;
  onComplete: () => void;
  onToday: () => void;
  onTomorrow: () => void;
  onToggleSub: () => void;
}) {
  const area = areaOf(state, task.areaId);
  const due = dueLabel(task);
  const od = isOverdue(task);
  const subs = subtasksOf(state, task.id);
  const person = task.personId ? state.people.find((p) => p.id === task.personId) : undefined;

  return (
    <li className="flex flex-col gap-1.5 px-3 py-2.5">
      <div className="flex items-start gap-2.5">
        <button
          type="button"
          onClick={onComplete}
          aria-label="Complete task"
          className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-muted-foreground/60 active:border-primary"
        />
        <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
          <div className="flex items-start justify-between gap-2">
            <span className="text-[15px] font-semibold leading-snug">{task.title}</span>
            <span className="m-mono shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold" style={PRIORITY_STYLES[task.priority]}>
              {task.priority}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted-foreground">
            {area ? (
              <span className="inline-flex items-center gap-1">
                <span className="h-1.5 w-1.5 rounded-full" style={{ background: area.color }} />
                {area.name}
              </span>
            ) : null}
            {due.label ? (
              <span className="m-mono" style={od ? { color: 'hsl(var(--destructive))', fontWeight: 600 } : undefined}>
                {due.label}
              </span>
            ) : null}
            {task.estMinutes ? <span className="m-mono">{task.estMinutes}m</span> : null}
            {task.type === 'call' ? (
              <span
                className="inline-flex items-center gap-0.5 rounded-sm px-1.5 py-0.5 text-[11px] font-medium"
                style={{ background: 'hsl(28 70% 45% / 0.14)', color: 'hsl(28 60% 32%)' }}
              >
                <Phone className="h-3 w-3" />
                Call
              </span>
            ) : null}
            {task.status === 'waiting' && task.waitingOn ? (
              <span style={{ color: 'hsl(28 60% 35%)' }}>Waiting: {task.waitingOn}</span>
            ) : null}
          </div>
          {person ? <div className="mt-0.5 text-[12px] text-muted-foreground">Contact: {person.name}</div> : null}
        </button>
      </div>
      <div className="flex items-center justify-between gap-2 pl-7">
        <div className="flex items-center gap-1.5">
          {od ? (
            <QaBtn onClick={onToday}>→ Today</QaBtn>
          ) : null}
          <QaBtn onClick={onTomorrow}>→ Tom</QaBtn>
          {subs.length ? (
            <button
              type="button"
              onClick={onToggleSub}
              className="m-mono rounded-sm border border-border bg-secondary px-2 py-0.5 text-[11px] text-muted-foreground"
            >
              {subs.length} subtask{subs.length === 1 ? '' : 's'}
            </button>
          ) : null}
        </div>
        <button type="button" onClick={onOpen} aria-label="Task actions" className="rounded p-0.5 text-muted-foreground active:bg-accent">
          <MoreHorizontal className="h-4 w-4" />
        </button>
      </div>
      {expanded && subs.length ? (
        <ul className="flex flex-col gap-1 border-t border-border/60 pl-7 pt-1.5">
          {subs.map((st) => (
            <li key={st.id} className="flex items-center gap-2 text-[12px] text-muted-foreground">
              <span className="inline-block h-3 w-3 rounded-sm border border-muted-foreground/60" />
              {st.title}
            </li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function QaBtn({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-sm border border-border bg-secondary px-2 py-0.5 text-[11px] font-medium text-foreground active:bg-accent"
    >
      {children}
    </button>
  );
}
