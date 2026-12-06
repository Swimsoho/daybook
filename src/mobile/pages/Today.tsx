import { Phone, Cake, Heart, CalendarClock, ChevronRight } from 'lucide-react';
import { daysUntil } from '@/mobile/lib/collections';
import { PRIORITY_STYLES } from '@/mobile/lib/colors';
import {
  areaOf,
  callList,
  daysSinceContact,
  isDone,
  isOverdue,
  isDueToday,
  overdueBy,
  tierName,
  todaysTasks,
  todoOpenTasks,
} from '@/mobile/lib/select';
import { useStore } from '@/lib/store';
import type { TabId } from '@/mobile/lib/types';
import type { AppState, Person, Task } from '@/lib/model';

// The daily driver, in the Daybook-mobile (Stitch) layout: a capacity bar, a 4-up stat strip,
// a "Focus for today" card list, a combined People & Dates list, and the morning brief. All of it
// is a view over the same store the desktop uses; colours come from theme tokens so it re-skins
// with whatever palette is active (Linen by default).

export function Today({
  onOpenTask,
  onToggleTask,
  onNav,
}: {
  onOpenTask: (id: string) => void;
  onToggleTask: (id: string) => void;
  onNav?: (tab: TabId) => void;
}) {
  const { state } = useStore();
  const { settings } = state;

  const now = todaysTasks(state);
  const open = todoOpenTasks(state);
  const dueTodayCount = open.filter(isDueToday).length;
  const overdueCount = open.filter(isOverdue).length;
  const doneToday = state.tasks.filter(
    (t) => isDone(t) && t.completedAt?.slice(0, 10) === new Date().toISOString().slice(0, 10),
  ).length;
  const toCall = callList(state).slice(0, settings.callGoal + 1);
  const pending = state.captures.filter((c) => c.status === 'pending').length;
  const upcoming = getUpcoming(state).slice(0, 2);

  const cap = Math.max(1, settings.dailyCapacity || 1);
  const capPct = Math.min(100, Math.round((doneToday / cap) * 100));

  return (
    <div className="flex flex-col gap-4">
      {/* Daily capacity */}
      <div className="flex flex-col gap-1.5 rounded border border-border bg-card p-2.5">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.04em] text-muted-foreground">
            Daily capacity
          </span>
          <span className="m-mono text-[11px] text-foreground">
            {doneToday} / {cap} done
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div className="h-full rounded-full bg-primary" style={{ width: `${capPct}%` }} />
        </div>
      </div>

      {/* Stat strip */}
      <div className="grid grid-cols-4 gap-1.5">
        <Stat label="Today" value={dueTodayCount} onClick={() => onNav?.('tasks')} />
        <Stat
          label="Overdue"
          value={overdueCount}
          tone="danger"
          onClick={() => onNav?.('tasks')}
        />
        <Stat label="Calls" value={toCall.length} tone="warn" onClick={() => onNav?.('people')} />
        <Stat
          label="Inbox"
          value={pending}
          valuePrimary
          onClick={() => onNav?.('inbox')}
        />
      </div>

      {/* Focus for today */}
      <section className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between px-0.5">
          <h2 className="text-[13px] font-medium text-muted-foreground">Focus for today</h2>
          <button
            type="button"
            onClick={() => onNav?.('tasks')}
            className="text-[11px] font-medium text-primary"
          >
            All tasks →
          </button>
        </div>
        {now.length ? (
          <ul className="divide-y divide-border overflow-hidden rounded border border-border bg-card">
            {now.map((t) => (
              <FocusRow
                key={t.id}
                task={t}
                state={state}
                onOpen={() => onOpenTask(t.id)}
                onToggle={() => onToggleTask(t.id)}
              />
            ))}
          </ul>
        ) : (
          <p className="rounded border border-border bg-card px-3 py-4 text-center text-[13px] text-muted-foreground">
            {state.tasks.length === 0
              ? 'No tasks yet. Tap Capture to add your first.'
              : 'Nothing due today. Enjoy it.'}
          </p>
        )}
      </section>

      {/* People & Dates */}
      {(toCall.length > 0 || upcoming.length > 0) && (
        <section className="flex flex-col gap-1.5">
          <h2 className="px-0.5 text-[13px] font-medium text-muted-foreground">People &amp; dates</h2>
          <div className="flex flex-col gap-2">
            {toCall.slice(0, 2).map((p) => (
              <CallCard key={p.id} person={p} state={state} onOpen={() => onNav?.('people')} />
            ))}
            {upcoming.map((d) => (
              <div
                key={`${d.name}-${d.days}`}
                className="flex items-center justify-between gap-3 rounded border border-border bg-card p-3"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <DateIcon kind={d.kind} />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[15px] font-semibold">{d.name}</span>
                    <span className="text-[12px] text-muted-foreground">
                      {d.days === 0 ? 'Today' : d.days === 1 ? 'Tomorrow' : `In ${d.days} days`}
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Morning brief */}
      {settings.features?.morningBrief !== false ? (
        <div className="rounded border border-border bg-secondary p-3">
          <h2 className="mb-1 text-[13px] font-medium text-muted-foreground">Morning brief</h2>
          <p className="m-0 text-[13px] leading-relaxed text-foreground/90">
            {brief(state, now, overdueCount, toCall.length)}
          </p>
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  tone,
  valuePrimary,
  onClick,
}: {
  label: string;
  value: number;
  tone?: 'danger' | 'warn';
  valuePrimary?: boolean;
  onClick?: () => void;
}) {
  const bg =
    tone === 'danger'
      ? 'hsl(var(--destructive) / 0.1)'
      : tone === 'warn'
        ? 'hsl(28 70% 45% / 0.12)'
        : 'hsl(var(--card))';
  const valColor =
    tone === 'danger'
      ? 'hsl(var(--destructive))'
      : tone === 'warn'
        ? 'hsl(28 65% 35%)'
        : valuePrimary
          ? 'hsl(var(--primary))'
          : 'hsl(var(--foreground))';
  return (
    <button
      type="button"
      onClick={onClick}
      style={{ background: bg }}
      className="flex flex-col items-start gap-0.5 rounded border border-border p-2 text-left active:opacity-80"
    >
      <span className="text-[11px] font-medium uppercase tracking-[0.03em] text-muted-foreground">
        {label}
      </span>
      <span className="m-mono text-[16px] font-semibold" style={{ color: valColor }}>
        {value}
      </span>
    </button>
  );
}

function FocusRow({
  task,
  state,
  onOpen,
  onToggle,
}: {
  task: Task;
  state: AppState;
  onOpen: () => void;
  onToggle: () => void;
}) {
  const area = areaOf(state, task.areaId)?.name;
  const od = isOverdue(task);
  const lead = od ? 'Overdue' : task.type === 'call' ? 'Call' : task.startTime ? to12h(task.startTime) : 'Today';
  const est = task.estMinutes ? `${task.estMinutes}m` : '';
  const meta = [lead, area, est].filter(Boolean).join(' · ');
  const metaColor = od ? 'hsl(var(--destructive))' : task.type === 'call' ? 'hsl(28 60% 35%)' : 'hsl(var(--muted-foreground))';
  return (
    <li className="flex items-start gap-2.5 p-3">
      <button
        type="button"
        onClick={onToggle}
        aria-label="Complete task"
        className="mt-0.5 h-5 w-5 shrink-0 rounded-full border border-muted-foreground/60 active:border-primary"
      />
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 text-left">
        <div className="flex items-start justify-between gap-2">
          <span className="text-[15px] font-semibold leading-snug">{task.title}</span>
          <span
            className="m-mono shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-semibold"
            style={PRIORITY_STYLES[task.priority]}
          >
            {task.priority}
          </span>
        </div>
        <span className="mt-0.5 block text-[12px]" style={{ color: metaColor }}>
          {meta}
        </span>
      </button>
    </li>
  );
}

function CallCard({
  person,
  state,
  onOpen,
}: {
  person: Person;
  state: AppState;
  onOpen: () => void;
}) {
  const since = daysSinceContact(person);
  const drift = overdueBy(state, person);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex items-center justify-between gap-3 rounded border border-border bg-card p-3 text-left active:bg-accent"
    >
      <div className="flex min-w-0 items-center gap-2.5">
        <Phone className="h-5 w-5 shrink-0" style={{ color: 'hsl(28 60% 38%)' }} />
        <div className="flex min-w-0 flex-col">
          <span className="truncate text-[15px] font-semibold">Call due: {person.name}</span>
          <span className="text-[12px] text-muted-foreground">
            {tierName(state, person.tier)} tier
            {since === null ? '' : ` · Last touch ${since}d ago`}
            {drift > 0 ? ` · ${drift}d overdue` : ''}
          </span>
        </div>
      </div>
      <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
    </button>
  );
}

function DateIcon({ kind }: { kind: string }) {
  if (/birth/i.test(kind)) return <Cake className="h-5 w-5 shrink-0 text-primary" />;
  if (/anniv/i.test(kind)) return <Heart className="h-5 w-5 shrink-0 text-destructive" />;
  return <CalendarClock className="h-5 w-5 shrink-0 text-muted-foreground" />;
}

function to12h(hhmm: string): string {
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h)) return hhmm;
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m || 0).padStart(2, '0')} ${ap}`;
}

type Upcoming = { name: string; kind: string; days: number };

// "Dates to Remember" tracker, next 30 days, nearest first (recurring dates roll forward).
function getUpcoming(state: AppState): Upcoming[] {
  const tracker = state.trackers.find((t) => /dates to remember/i.test(t.name));
  if (!tracker) return [];
  const nameCol = tracker.columns.find((c) => c.isTitle);
  const dateCol = tracker.columns.find((c) => c.type === 'date');
  const repeatCol = tracker.columns.find((c) => c.type === 'checkbox');
  const typeCol = tracker.columns.find((c) => c.type === 'select');
  if (!nameCol || !dateCol) return [];
  return state.entries
    .filter((e) => e.trackerId === tracker.id)
    .map((e) => ({
      name: String(e.values[nameCol.key] ?? 'Untitled'),
      kind: typeCol ? String(e.values[typeCol.key] ?? '') : '',
      days: daysUntil(
        String(e.values[dateCol.key] ?? ''),
        repeatCol ? Boolean(e.values[repeatCol.key]) : false,
      ),
    }))
    .filter((d): d is Upcoming => d.days !== null && d.days >= 0 && d.days <= 30)
    .sort((a, b) => a.days - b.days);
}

// Built from the live list so it stays true as things get done.
function brief(
  state: AppState,
  now: ReturnType<typeof todaysTasks>,
  overdueCount: number,
  callCount: number,
): string {
  if (!now.length && !callCount) return 'Nothing due and nobody waiting on a call. Clear day.';
  const parts: string[] = [];
  const top = now.slice(0, 3).map((t) => lowerFirst(t.title));
  if (top.length) {
    parts.push(
      `Top of your day: ${top.slice(0, -1).join(', ')}${top.length > 1 ? ', and ' : ''}${
        top[top.length - 1]
      }.`,
    );
  }
  if (overdueCount) parts.push(`${overdueCount} item${overdueCount === 1 ? '' : 's'} overdue.`);
  if (callCount) parts.push(`${callCount} ${callCount === 1 ? 'person is' : 'people are'} worth a call.`);
  const stalled = state.projects.find(
    (p) =>
      p.status === 'active' &&
      (Date.now() - new Date(p.lastActivity + 'T12:00:00').getTime()) / 86_400_000 >=
        state.settings.stallDays,
  );
  if (stalled) parts.push(`“${stalled.name}” has gone quiet — worth restarting or parking?`);
  return parts.join(' ');
}

function lowerFirst(s: string): string {
  return s.charAt(0).toLowerCase() + s.slice(1);
}
