import { useState } from 'react';
import { toast } from 'sonner';
import { Phone, UserPlus, Search } from 'lucide-react';
import { useStore } from '@/lib/store';
import { Avatar } from '@/mobile/components/bits';
import { callList, daysSinceContact, overdueBy, tierColor, tierName, tiersOf } from '@/mobile/lib/select';
import { today } from '@/lib/model';
import type { AppState, Person } from '@/lib/model';

// Mobile People, in the Daybook-mobile (Stitch) layout: search, tier filter chips, a "Calls due"
// cadence-nudge section with one-tap Log, then contacts grouped by tier. A view over the same
// people/interactions the desktop uses.

export function People({ onOpenPerson }: { onOpenPerson: (id: string) => void }) {
  const { state, addPerson, logInteraction } = useStore();
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState<string>('all'); // 'all' | 'calls' | 'vip' | tierId
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');

  const tiers = tiersOf(state);
  const callers = callList(state);
  const callerIds = new Set(callers.map((p) => p.id));

  const ql = q.trim().toLowerCase();
  const match = (p: Person) =>
    !ql ||
    p.name.toLowerCase().includes(ql) ||
    (p.how ?? '').toLowerCase().includes(ql) ||
    (p.topics ?? '').toLowerCase().includes(ql) ||
    tierName(state, p.tier).toLowerCase().includes(ql);

  const logTouch = (p: Person) => {
    logInteraction({ personId: p.id, channel: 'call', date: today(), purpose: 'Quick log', outcome: 'Logged from mobile', sentiment: 'neutral' });
    toast.success(`Logged a touch with ${p.name}`);
  };
  const add = () => {
    const n = newName.trim();
    if (!n) return;
    const p = addPerson({ name: n });
    setNewName('');
    setAdding(false);
    toast.success(`${n} added`);
    onOpenPerson(p.id);
  };

  let shown = state.people.filter(match);
  if (filter === 'calls') shown = shown.filter((p) => callerIds.has(p.id));
  else if (filter === 'vip') shown = shown.filter((p) => p.vip);
  else if (filter !== 'all') shown = shown.filter((p) => p.tier === filter);

  const showNudge = filter === 'all' && !ql && callers.length > 0;

  return (
    <div className="flex flex-col gap-3">
      {/* count + add */}
      <div className="flex items-center justify-between">
        <span className="text-[12px] text-muted-foreground">
          {state.people.length} contact{state.people.length === 1 ? '' : 's'}
        </span>
        <button
          type="button"
          onClick={() => setAdding((a) => !a)}
          className="inline-flex items-center gap-1 rounded bg-primary px-2.5 py-1.5 text-[12px] font-medium text-primary-foreground active:opacity-80"
        >
          <UserPlus className="h-3.5 w-3.5" />
          Add
        </button>
      </div>
      {adding ? (
        <div className="flex gap-1.5">
          <input
            autoFocus
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') add(); if (e.key === 'Escape') setAdding(false); }}
            placeholder="New contact name"
            className="h-9 flex-1 rounded border border-border bg-card px-3 text-[14px] outline-none focus:border-primary"
          />
          <button type="button" onClick={add} className="rounded bg-primary px-3 text-[13px] font-medium text-primary-foreground">Add</button>
        </div>
      ) : null}

      {/* search */}
      <label className="flex items-center gap-2 rounded border border-border bg-card px-3 py-1.5 focus-within:border-primary">
        <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Search name, topic, or tier…"
          className="w-full border-0 bg-transparent p-0 text-[13px] outline-none placeholder:text-muted-foreground"
        />
      </label>

      {/* tier chips */}
      <div className="-mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
        <Chip active={filter === 'all'} onClick={() => setFilter('all')}>All tiers</Chip>
        <Chip active={filter === 'calls'} onClick={() => setFilter('calls')}>Calls due ({callers.length})</Chip>
        <Chip active={filter === 'vip'} onClick={() => setFilter('vip')}>VIP</Chip>
        {tiers.map((t) => (
          <Chip key={t.id} active={filter === t.id} onClick={() => setFilter(t.id)} dot={tierColor(state, t.id)}>
            {t.name}
          </Chip>
        ))}
      </div>

      {/* Calls-due nudge */}
      {showNudge ? (
        <section className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between px-0.5">
            <h2 className="text-[13px] font-medium" style={{ color: 'hsl(28 60% 35%)' }}>Cadence nudges · Calls due</h2>
            <span className="m-mono text-[11px] text-muted-foreground">{callers.length}</span>
          </div>
          <div className="flex flex-col gap-2">
            {callers.slice(0, 6).map((p) => (
              <NudgeCard key={p.id} p={p} state={state} onOpen={() => onOpenPerson(p.id)} onLog={() => logTouch(p)} />
            ))}
          </div>
        </section>
      ) : null}

      {/* List */}
      {showNudge ? (
        tiers.map((t) => {
          const items = shown.filter((p) => p.tier === t.id);
          if (!items.length) return null;
          return <TierSection key={t.id} title={t.name} items={items} state={state} onOpen={onOpenPerson} />;
        })
      ) : shown.length ? (
        <TierSection title={filterLabel(filter, tiers)} items={shown} state={state} onOpen={onOpenPerson} />
      ) : (
        <p className="rounded border border-border bg-card px-3 py-6 text-center text-[13px] text-muted-foreground">
          No contacts match.
        </p>
      )}
    </div>
  );
}

function filterLabel(filter: string, tiers: ReturnType<typeof tiersOf>): string {
  if (filter === 'calls') return 'Calls due';
  if (filter === 'vip') return 'VIP';
  return tiers.find((t) => t.id === filter)?.name ?? 'Contacts';
}

function Chip({ active, dot, onClick, children }: { active: boolean; dot?: string; onClick: () => void; children: React.ReactNode }) {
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

function NudgeCard({ p, state, onOpen, onLog }: { p: Person; state: AppState; onOpen: () => void; onLog: () => void }) {
  const since = daysSinceContact(p);
  const drift = overdueBy(state, p);
  return (
    <article className="flex items-center justify-between gap-3 rounded border border-border bg-card p-3">
      <button type="button" onClick={onOpen} className="flex min-w-0 items-center gap-2.5 text-left">
        <Avatar name={p.name} color={tierColor(state, p.tier)} size={36} />
        <div className="flex min-w-0 flex-col">
          <div className="flex items-center gap-1.5">
            <span className="truncate text-[15px] font-semibold">{p.name}</span>
            {p.vip ? (
              <span className="shrink-0 rounded-sm px-1.5 py-0.5 text-[11px] font-medium" style={{ background: 'hsl(28 70% 45% / 0.14)', color: 'hsl(28 60% 32%)' }}>VIP</span>
            ) : null}
          </div>
          <span className="truncate text-[12px] text-muted-foreground">
            {tierName(state, p.tier)}
            {since === null ? ' · no touch logged' : ` · Last touch ${since}d ago`}
            {drift > 0 ? ` · ${drift}d over` : ''}
          </span>
        </div>
      </button>
      <button
        type="button"
        onClick={onLog}
        className="inline-flex shrink-0 items-center gap-1 rounded bg-primary px-2.5 py-1.5 text-[12px] font-medium text-primary-foreground active:opacity-80"
      >
        <Phone className="h-3.5 w-3.5" />
        Log
      </button>
    </article>
  );
}

function TierSection({
  title,
  items,
  state,
  onOpen,
}: {
  title: string;
  items: Person[];
  state: AppState;
  onOpen: (id: string) => void;
}) {
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between px-0.5">
        <h2 className="text-[13px] font-medium text-muted-foreground">{title}</h2>
        <span className="m-mono text-[11px] text-muted-foreground">{items.length}</span>
      </div>
      <ul className="divide-y divide-border overflow-hidden rounded border border-border bg-card">
        {items.map((p) => {
          const since = daysSinceContact(p);
          const sub = [p.how, p.topics ? `Topics: ${p.topics}` : ''].filter(Boolean).join(' · ') || (p.flaggedForCall ? 'Flagged for call' : tierName(state, p.tier));
          return (
            <li key={p.id}>
              <button type="button" onClick={() => onOpen(p.id)} className="flex w-full items-center justify-between gap-3 p-3 text-left active:bg-accent">
                <div className="flex min-w-0 items-center gap-2.5">
                  <Avatar name={p.name} color={tierColor(state, p.tier)} size={32} />
                  <div className="flex min-w-0 flex-col">
                    <span className="truncate text-[15px] font-semibold">{p.name}</span>
                    <span className="truncate text-[12px] text-muted-foreground">{sub}</span>
                  </div>
                </div>
                <span className="m-mono shrink-0 text-[11px] text-muted-foreground">{since === null ? '—' : `${since}d`}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
