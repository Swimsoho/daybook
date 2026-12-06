import React, { useState } from 'react'
import { toast } from 'sonner'
import { Check, Mail, MessageCircle, MessageSquare, Mic, PenLine, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { SearchableSelect } from '@/components/ui/searchable-select'
import { Source, fmtDate } from '@/lib/model'
import { actionUsage, areaUsage, categoriesForArea, categoryUsage, trackerUsage, useStore, withPopularFirst } from '@/lib/store'
import { useSpeech } from '@/hooks/useSpeech'
import { EmptyNote, PriorityChip, SectionTitle } from '@/components/bits'
import { ExportMenu } from '@/components/ExportMenu'

const SOURCE_ICON: Record<Source, React.ReactNode> = {
  whatsapp: <MessageCircle className="h-3.5 w-3.5 text-[hsl(152_35%_35%)]" />,
  sms: <MessageSquare className="h-3.5 w-3.5 text-[hsl(260_40%_50%)]" />,
  email: <Mail className="h-3.5 w-3.5 text-[hsl(215_45%_42%)]" />,
  voice: <Mic className="h-3.5 w-3.5 text-[hsl(17_63%_47%)]" />,
  manual: <PenLine className="h-3.5 w-3.5 text-muted-foreground" />,
}

export default function InboxPage() {
  const { state, acceptCapture, dismissCapture, capture } = useStore()
  const pending = state.captures.filter(c => c.status === 'pending')
  const processed = state.captures.filter(c => c.status !== 'pending').slice(0, 6)
  const [reassign, setReassign] = useState<Record<string, string>>({})
  const [reassignCategory, setReassignCategory] = useState<Record<string, string>>({})
  const [reassignAction, setReassignAction] = useState<Record<string, string>>({})
  // '' = file as a task; any other value = a tracker id. Undefined (key absent) means "leave the
  // router's own guess alone" — only set once the person actually touches the File as picker.
  const [fileAs, setFileAs] = useState<Record<string, string>>({})
  const [titleEdit, setTitleEdit] = useState<Record<string, string>>({})
  const [dueEdit, setDueEdit] = useState<Record<string, string>>({})

  // Every active tracker, across every Collection — this is what makes "add this to Notes /
  // Movies / whatever" possible from the Inbox even when the router filed it as a plain task
  // (or vice versa): the destination here always wins over the router's guess at confirm time.
  const trackerOptionsBase = withPopularFirst(
    state.trackers.filter(t => t.active), t => trackerUsage(state, t.id), t => t.name,
  )
  const trackerOptions = [
    { value: '', label: 'Task (to-do)' },
    ...trackerOptionsBase.ordered.map(t => ({
      value: t.id, label: t.name, hint: state.collections.find(col => col.id === t.collectionId)?.name,
    })),
  ]
  const trackerPopularCount = trackerOptionsBase.popularCount > 0 ? trackerOptionsBase.popularCount + 1 : 0

  const areaOptionsBase = withPopularFirst(state.areas.filter(a => a.active), a => areaUsage(state, a.id), a => a.name)
  const areaOptions = [{ value: '', label: 'No area' }, ...areaOptionsBase.ordered.map(a => ({ value: a.id, label: a.name }))]
  const areaPopularCount = areaOptionsBase.popularCount > 0 ? areaOptionsBase.popularCount + 1 : 0

  const actionOptionsBase = withPopularFirst(state.actions.filter(a => a.active), a => actionUsage(state, a.id), a => a.name)
  const actionOptions = [{ value: '', label: 'No action' }, ...actionOptionsBase.ordered.map(a => ({ value: a.id, label: a.name }))]
  const actionPopularCount = actionOptionsBase.popularCount > 0 ? actionOptionsBase.popularCount + 1 : 0

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.5fr_1fr]">
      <div className="grid grid-cols-1 gap-4 content-start">
        <section className="border border-border bg-card shadow-sm rounded-lg rise-in">
          <div className="px-4 pt-3.5 pb-1 flex items-baseline justify-between">
            <SectionTitle className="mb-0">One inbox, cleared lightly</SectionTitle>
            <div className="flex items-center gap-2">
              <span className="text-[11px] text-muted-foreground">{pending.length} to confirm</span>
              <ExportMenu className="h-7" getData={() => ({
                title: 'Inbox — to confirm',
                headers: ['Source', 'Captured', 'Proposed title', 'Filed as'],
                rows: pending.map(c => [
                  c.source,
                  c.text,
                  c.proposal.title ?? '',
                  c.proposal.kind === 'entry'
                    ? (state.trackers.find(t => t.id === c.proposal.trackerId)?.name ?? 'Collection')
                    : c.proposal.kind === 'contact' ? 'New contact' : 'Task',
                ]),
                filenameBase: 'daybook-inbox',
              })} />
            </div>
          </div>
          {pending.length === 0 && <EmptyNote>Inbox zero. Triage is a two-minute glance, not a chore.</EmptyNote>}
          {pending.map(c => {
            const p = c.proposal
            const effectiveAreaId = reassign[c.id] ?? p.areaId
            const area = state.areas.find(a => a.id === effectiveAreaId)
            const project = state.projects.find(pr => pr.id === p.projectId)
            const person = state.people.find(x => x.id === p.personId)
            const effectiveTrackerId = fileAs[c.id] !== undefined ? fileAs[c.id] : (p.kind === 'entry' ? p.trackerId ?? '' : '')
            const isEntry = !!effectiveTrackerId
            // A contact capture (unless the user redirected it via File-as) creates a Person, so it
            // hides the task-only area/category/action controls and shows the parsed phone/email.
            const isContact = p.kind === 'contact' && fileAs[c.id] === undefined
            const tracker = state.trackers.find(t => t.id === effectiveTrackerId)
            const categoryId = reassignCategory[c.id] ?? p.categoryIds?.[0]
            const category = state.categories.find(cat => cat.id === categoryId)
            const actionId = reassignAction[c.id] ?? p.actionIds?.[0]
            const action = state.actions.find(act => act.id === actionId)
            const categoryOptionsBase = withPopularFirst(
              categoriesForArea(state.categories, effectiveAreaId, categoryId), cat => categoryUsage(state, cat.id), cat => cat.name,
            )
            const categoryOptions = [
              { value: '', label: 'No category' },
              ...categoryOptionsBase.ordered.map(cat => ({
                value: cat.id, label: cat.name, hint: cat.level > 0 ? state.categories.find(x => x.id === cat.parentId)?.name : undefined,
              })),
            ]
            const categoryPopularCount = categoryOptionsBase.popularCount > 0 ? categoryOptionsBase.popularCount + 1 : 0
            return (
              <div key={c.id} className="border-b border-border/70 last:border-0 px-4 py-3">
                <div className="flex flex-wrap items-start gap-2.5">
                  <span className="mt-0.5">{SOURCE_ICON[c.source]}</span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[13.5px]">“{c.text}”</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
                      <span className="text-muted-foreground">AI filed as</span>
                      <span className="border border-border rounded-sm bg-background px-1.5 py-px capitalize">{isContact ? 'New contact' : isEntry ? `${tracker?.name} entry` : p.taskType === 'call' ? 'to-call' : p.kind === 'entry' ? 'task' : p.kind}</span>
                      {isContact && (p.contactPhone || p.contactEmail) && (
                        <span className="border border-border rounded-sm bg-background px-1.5 py-px text-muted-foreground">{[p.contactPhone, p.contactEmail].filter(Boolean).join(' · ')}</span>
                      )}
                      {!isEntry && !isContact && area && (
                        <span className="border border-border rounded-sm bg-background px-1.5 py-px inline-flex items-center gap-1">
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: area.color }} />
                          {area.name}{project && ` › ${project.name}`}
                        </span>
                      )}
                      {person && <span className="border border-border rounded-sm bg-background px-1.5 py-px">→ {person.name}</span>}
                      {!isEntry && !isContact && category && (
                        <span className="border border-border rounded-sm bg-background px-1.5 py-px">
                          {category.level > 0 ? `${state.categories.find(x => x.id === category.parentId)?.name ?? '—'} › ` : ''}{category.name}
                        </span>
                      )}
                      {!isEntry && !isContact && action && (
                        <span className="border border-border rounded-sm bg-background px-1.5 py-px">{action.name}</span>
                      )}
                      <PriorityChip p={p.priority} />
                      {p.due && <span className="text-muted-foreground tabular">due {fmtDate(p.due)}</span>}
                    </div>
                    <p className="mt-1 text-[11px] text-muted-foreground italic">{p.explanation}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 w-full pl-[26px]">
                    <Input
                      value={titleEdit[c.id] ?? p.title}
                      onChange={e => setTitleEdit(t => ({ ...t, [c.id]: e.target.value }))}
                      className="h-7 w-[130px] sm:w-[150px] text-[11.5px] bg-background"
                      placeholder={isContact ? 'Contact name' : 'Title'}
                    />
                    {isContact ? (
                      <span className="h-7 inline-flex items-center px-2 text-[11px] text-muted-foreground border border-dashed border-border rounded-sm bg-background">Creates a contact in People</span>
                    ) : (
                      <span className="inline-flex items-center gap-1">
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">File into</span>
                        <SearchableSelect
                          value={effectiveTrackerId}
                          onValueChange={v => setFileAs(f => ({ ...f, [c.id]: v }))}
                          options={trackerOptions}
                          popularCount={trackerPopularCount}
                          placeholder="Task or Collection…"
                          searchPlaceholder="Task, or a Collection (Movies, Notes…)"
                          className="h-7 w-[136px] sm:w-[150px] text-[11px] bg-background"
                        />
                      </span>
                    )}
                    {!isEntry && !isContact && (
                      <>
                        <SearchableSelect
                          value={reassign[c.id] ?? p.areaId ?? ''}
                          onValueChange={v => setReassign(r => ({ ...r, [c.id]: v }))}
                          options={areaOptions}
                          popularCount={areaPopularCount}
                          placeholder="area"
                          searchPlaceholder="Search areas…"
                          className="h-7 w-[100px] sm:w-[110px] text-[11px] bg-background"
                        />
                        <SearchableSelect
                          value={categoryId ?? ''}
                          onValueChange={v => setReassignCategory(r => ({ ...r, [c.id]: v }))}
                          options={categoryOptions}
                          popularCount={categoryPopularCount}
                          placeholder="category"
                          searchPlaceholder="Search categories…"
                          className="h-7 w-[110px] sm:w-[130px] text-[11px] bg-background"
                        />
                        <SearchableSelect
                          value={actionId ?? ''}
                          onValueChange={v => setReassignAction(r => ({ ...r, [c.id]: v }))}
                          options={actionOptions}
                          popularCount={actionPopularCount}
                          placeholder="action"
                          searchPlaceholder="Search actions…"
                          className="h-7 w-[100px] sm:w-[116px] text-[11px] bg-background"
                        />
                        {/* Due date — set (or change) when the task lands, right here on the card */}
                        <input
                          type="date"
                          value={dueEdit[c.id] ?? p.due ?? ''}
                          onChange={e => setDueEdit(d => ({ ...d, [c.id]: e.target.value }))}
                          title="Due date"
                          className="h-7 px-1.5 text-[11px] border border-border rounded-sm bg-background text-foreground outline-none cursor-pointer"
                        />
                      </>
                    )}
                    <Button size="sm" className="h-7 px-2" onClick={() => {
                      acceptCapture(c.id, {
                        areaId: reassign[c.id] ?? p.areaId,
                        categoryIds: (reassignCategory[c.id] ?? p.categoryIds?.[0]) ? [reassignCategory[c.id] ?? p.categoryIds![0]] : [],
                        actionIds: (reassignAction[c.id] ?? p.actionIds?.[0]) ? [reassignAction[c.id] ?? p.actionIds![0]] : undefined,
                        trackerId: fileAs[c.id],
                        title: titleEdit[c.id],
                        due: dueEdit[c.id],
                      })
                      toast.success('Filed — corrections teach the router over time')
                    }}><Check className="h-3.5 w-3.5" /></Button>
                    <Button size="sm" variant="ghost" className="h-7 px-2" onClick={() => { dismissCapture(c.id); toast('Archived — never deleted') }}><X className="h-3.5 w-3.5" /></Button>
                  </div>
                </div>
              </div>
            )
          })}
        </section>

        {processed.length > 0 && (
          <section className="border border-border bg-card/60 shadow-sm">
            <div className="px-4 pt-3 pb-1"><SectionTitle className="mb-0">Recently processed</SectionTitle></div>
            {processed.map(c => (
              <div key={c.id} className="px-4 py-1.5 border-b border-border/50 last:border-0 flex items-center gap-2 text-[12.5px] text-muted-foreground">
                {SOURCE_ICON[c.source]}
                <span className="truncate flex-1">“{c.text}”</span>
                <span className="text-[10.5px] uppercase tracking-wide">{c.status}</span>
              </div>
            ))}
          </section>
        )}
      </div>

      {/* WhatsApp simulator */}
      <WhatsAppPanel onSend={(text, source) => {
        const cap = capture(text, source)
        toast.success(`Captured — proposed: ${cap.proposal.explanation}`)
      }} />
    </div>
  )
}

function WhatsAppPanel({ onSend }: { onSend: (text: string, source: Source) => void }) {
  const [text, setText] = useState('')
  const [sent, setSent] = useState<string[]>([])
  const speech = useSpeech(t => {
    onSend(t, 'voice')
    setSent(s => [...s, `🎙 ${t}`])
  })
  const send = (src: Source) => {
    if (!text.trim()) return
    onSend(text, src)
    setSent(s => [...s, text])
    setText('')
  }
  function micTap() {
    if (speech.listening) { speech.stop(); return }
    if (!speech.supported || !speech.start()) {
      // graceful fallback: simulate a transcribed voice note
      const demo = 'voice note: remind me to book the car MOT this week'
      onSend(demo, 'voice')
      setSent(s => [...s, `🎙 (mic unavailable here — simulated) ${demo}`])
      toast('Mic not available in this window — sent a simulated voice note instead')
    }
  }
  return (
    <section className="border border-border bg-card shadow-sm rounded-lg rise-in h-fit" style={{ animationDelay: '80ms' }}>
      <div className="px-4 py-2.5 bg-primary text-primary-foreground flex items-center gap-2">
        <MessageCircle className="h-4 w-4" />
        <div>
          <div className="text-[12.5px] font-semibold leading-tight">WhatsApp capture</div>
          <div className="text-[10px] opacity-70 leading-tight">placeholder — Business API connects in a later phase</div>
        </div>
      </div>
      <div className="p-3 grid grid-cols-1 gap-2 bg-[hsl(42_30%_90%)] min-h-[180px] content-start">
        <div className="justify-self-start max-w-[85%] bg-card border border-border rounded-md rounded-tl-none px-3 py-2 text-[12.5px]">
          Send anything on your mind — no forms, no menus. Try:<br />
          <span className="text-muted-foreground italic">“call David re school urgent”<br />“idea: build a sukkah shed”<br />“add Dune Part Two to my movies list”<br />“t: renew the car insurance this week”<br />“note: check if the warranty covers this”</span>
        </div>
        {sent.map((m, i) => (
          <div key={i} className="justify-self-end max-w-[85%] bg-[hsl(100_30%_88%)] border border-[hsl(100_20%_75%)] rounded-md rounded-tr-none px-3 py-2 text-[12.5px]">
            {m}
          </div>
        ))}
        {sent.length > 0 && (
          <div className="justify-self-start max-w-[85%] bg-card border border-border rounded-md rounded-tl-none px-3 py-2 text-[12px] text-muted-foreground">
            Filed ✓ — check the inbox on the left. Reply 1 to change area (in the real bot).
          </div>
        )}
      </div>
      <div className="p-2.5 flex gap-1.5 border-t border-border">
        <input
          value={text}
          onChange={e => setText(e.target.value)}
          onKeyDown={e => e.key === 'Enter' && send('whatsapp')}
          placeholder="Type a message…"
          className="flex-1 h-9 rounded-full border border-input bg-background px-3.5 text-[13px] outline-none focus:border-primary"
        />
        <Button size="sm" className="h-9 rounded-full px-3" onClick={() => send('whatsapp')}>Send</Button>
        <Button
          size="sm"
          variant={speech.listening ? 'default' : 'outline'}
          className={`h-9 rounded-full px-3 ${speech.listening ? 'bg-[hsl(8_60%_41%)] hover:bg-[hsl(8_60%_36%)] animate-pulse' : ''}`}
          title="Record a voice note — transcribed and routed like any capture"
          onClick={micTap}
        >
          <Mic className="h-4 w-4" />
        </Button>
      </div>
      <p className="px-3 pb-2.5 text-[10.5px] text-muted-foreground">
        Also feeds this inbox: forwarded email (capture@…), the dashboard quick-add, SMS, and Telegram/Slack. Prefixes t: c: i: n: ? are optional shorthand — and whatever the router guesses, "File as" below always lets you redirect a capture to any Collection/tracker (or back to a task) before confirming.
      </p>
    </section>
  )
}
