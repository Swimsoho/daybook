import { useState } from 'react';
import { toast } from 'sonner';
import { Zap } from 'lucide-react';
import { useStore } from '@/lib/store';
import type { AppState, Capture } from '@/lib/model';

// Mobile Inbox, in the Daybook-mobile (Stitch) layout: a quick-capture bar and triage cards —
// each shows the source, the AI route, the captured text, and Confirm / Re-file / Dismiss. A view
// over the same captures the desktop inbox uses.

const SOURCE_LABEL: Record<string, string> = {
  whatsapp: 'WhatsApp',
  sms: 'SMS',
  email: 'Email',
  voice: 'Voice',
  manual: 'Manual',
};

export function Inbox() {
  const { state, capture, acceptCapture, dismissCapture } = useStore();
  const [draft, setDraft] = useState('');
  const [refiling, setRefiling] = useState<string | null>(null);

  const pending = state.captures.filter((c) => c.status === 'pending');
  const trackers = state.trackers.filter((t) => t.active);
  const areas = state.areas.filter((a) => a.active);

  function add() {
    const v = draft.trim();
    if (!v) return;
    const cap = capture(v, 'manual');
    setDraft('');
    toast.success('Captured', { description: cap.proposal.explanation });
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Quick capture */}
      <label className="flex items-center gap-2 rounded border border-border bg-card px-3 py-2 focus-within:border-primary">
        <Zap className="h-[18px] w-[18px] shrink-0 text-primary" />
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          placeholder="Capture anything… (t:, c:, i:, n:)"
          className="w-full border-0 bg-transparent p-0 text-[14px] outline-none placeholder:text-muted-foreground"
        />
      </label>

      {pending.length === 0 ? (
        <div className="flex flex-col items-center gap-1 rounded border border-border bg-card px-3 py-8 text-center">
          <span className="text-[15px] font-semibold">Inbox zero</span>
          <span className="text-[13px] text-muted-foreground">Triage is a glance, not a chore.</span>
        </div>
      ) : (
        pending.map((c) => (
          <Card
            key={c.id}
            cap={c}
            state={state}
            refiling={refiling === c.id}
            onToggleRefile={() => setRefiling((r) => (r === c.id ? null : c.id))}
            onConfirm={(ov) => {
              acceptCapture(c.id, ov);
              setRefiling(null);
              toast.success('Filed');
            }}
            onDismiss={() => {
              dismissCapture(c.id);
              toast('Archived — never deleted');
            }}
            trackers={trackers}
            areas={areas}
          />
        ))
      )}
    </div>
  );
}

function routeLabel(state: AppState, c: Capture): string {
  const p = c.proposal;
  if (p.kind === 'contact') return 'New contact';
  if (p.kind === 'entry' || p.trackerId) {
    const tr = state.trackers.find((t) => t.id === p.trackerId);
    return `Collection · ${tr?.name ?? 'tracker'}`;
  }
  const area = state.areas.find((a) => a.id === p.areaId)?.name;
  const kind = p.taskType === 'call' ? 'Call' : 'Task';
  return [kind, area].filter(Boolean).join(' · ');
}

function Card({
  cap,
  state,
  refiling,
  onToggleRefile,
  onConfirm,
  onDismiss,
  trackers,
  areas,
}: {
  cap: Capture;
  state: AppState;
  refiling: boolean;
  onToggleRefile: () => void;
  onConfirm: (overrides?: { trackerId?: string; areaId?: string }) => void;
  onDismiss: () => void;
  trackers: AppState['trackers'];
  areas: AppState['areas'];
}) {
  // Re-file picks: '' destination = file as a task; a tracker id = that collection. Default to the
  // router's own guess so Save-without-changing files exactly where the AI proposed.
  const [dest, setDest] = useState<string>(cap.proposal.trackerId ?? '');
  const [areaId, setAreaId] = useState<string>(cap.proposal.areaId ?? '');

  return (
    <article className="flex flex-col gap-2 rounded border border-border bg-card p-3">
      <div className="flex items-center justify-between gap-2">
        <span className="m-mono rounded-sm bg-secondary px-1.5 py-0.5 text-[11px] text-muted-foreground">
          {SOURCE_LABEL[cap.source] ?? cap.source}
        </span>
        <span className="text-[12px] font-medium text-primary">AI route: {routeLabel(state, cap)}</span>
      </div>
      <p className="text-[15px] font-semibold leading-snug">{cap.text}</p>

      {refiling ? (
        <div className="grid gap-2 border-t border-border/60 pt-2">
          <label className="grid gap-1">
            <span className="text-[11px] font-medium uppercase tracking-[0.03em] text-muted-foreground">File into</span>
            <select
              value={dest}
              onChange={(e) => setDest(e.target.value)}
              className="h-9 rounded border border-border bg-card px-2 text-[13px] outline-none focus:border-primary"
            >
              <option value="">Task (to-do)</option>
              {trackers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </label>
          {dest === '' ? (
            <label className="grid gap-1">
              <span className="text-[11px] font-medium uppercase tracking-[0.03em] text-muted-foreground">Area</span>
              <select
                value={areaId}
                onChange={(e) => setAreaId(e.target.value)}
                className="h-9 rounded border border-border bg-card px-2 text-[13px] outline-none focus:border-primary"
              >
                <option value="">No area</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="flex gap-1.5">
            <button
              type="button"
              onClick={() => onConfirm({ trackerId: dest, areaId: dest === '' ? areaId || undefined : undefined })}
              className="flex-1 rounded bg-primary py-2 text-[13px] font-medium text-primary-foreground active:opacity-80"
            >
              File here
            </button>
            <button
              type="button"
              onClick={onToggleRefile}
              className="rounded border border-border bg-secondary px-3 py-2 text-[13px] font-medium text-muted-foreground active:bg-accent"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-3 gap-1.5 pt-1">
          <button
            type="button"
            onClick={() => onConfirm()}
            className="rounded bg-primary py-1.5 text-[13px] font-medium text-primary-foreground active:opacity-80"
          >
            Confirm
          </button>
          <button
            type="button"
            onClick={onToggleRefile}
            className="rounded border border-border bg-secondary py-1.5 text-[13px] font-medium text-foreground active:bg-accent"
          >
            Re-file
          </button>
          <button
            type="button"
            onClick={onDismiss}
            className="rounded border border-border bg-secondary py-1.5 text-[13px] font-medium text-muted-foreground active:bg-accent"
          >
            Dismiss
          </button>
        </div>
      )}
    </article>
  );
}
