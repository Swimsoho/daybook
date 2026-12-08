import { useState } from 'react'
import { Search, BookOpen, Download, ExternalLink } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

// Living user manual — the in-app guide to everything Daybook does. Kept up to date as features
// ship (add/extend a Topic entry whenever a feature changes). Plain, non-technical language.
// LAST UPDATED: 2026-12-06.

type Topic = { id: string; title: string; body: React.ReactNode; tags?: string }

const TOPICS: Topic[] = [
  {
    id: 'overview', title: 'What Daybook is', tags: 'start overview intro basics',
    body: (
      <>
        <p>Daybook runs your whole life from one place: your <b>tasks</b> and to-dos, the <b>projects</b> they belong to, the <b>people</b> you deal with, and the <b>lists</b> you keep (subscriptions, movies, your AI tools, anything). You capture things fast, and Daybook helps you decide what actually needs doing.</p>
        <p>The core idea: <b>capture first, organise later</b>. Throw anything into the Inbox (or text it in), and sort it when you’re ready.</p>
      </>
    ),
  },
  {
    id: 'capture', title: 'Capturing things (Inbox & channels)', tags: 'inbox capture telegram slack sms whatsapp email quick add',
    body: (
      <>
        <p>Use the <b>Quick capture</b> box at the top of any screen to jot something — Daybook pre-sorts it and drops it in your <b>Inbox</b>, where you confirm or redirect it.</p>
        <p>You can also capture from outside the app:</p>
        <ul>
          <li><b>Telegram / Slack / SMS:</b> message your connected bot and it lands in your Inbox like any capture. Set these up in Settings → Telegram &amp; Slack.</li>
          <li><b>From an email:</b> on the Tasks page, “From email” lets you paste, drag in, or upload an email (.eml). It becomes a task — or, when the email looks like a bill or receipt, you can log it straight to your <b>Subscriptions</b> list (it pulls out the service, cost and renewal date for you to confirm).</li>
        </ul>
        <p>Shortcuts you can type into any capture channel: <code>t:</code> task, <code>c:</code> call, <code>i:</code> / <code>idea:</code> idea, <code>n:</code> / <code>note:</code> note, <code>contact: Name</code> to add a person, <code>add X to my movies list</code> to file into a tracker.</p>
      </>
    ),
  },
  {
    id: 'tasks', title: 'Tasks', tags: 'tasks priority status due time contacts waiting reschedule',
    body: (
      <>
        <p>A task is one thing to do. It has a <b>priority</b> (P0–P3) and a <b>status</b> (next, waiting, someday, done…), and those decide where it shows up (Today, This Week, etc.).</p>
        <p>In a task’s detail you can: edit the title at the top, set a due date and (for calls/meetings) a time, add notes, and link <b>contacts</b>.</p>
        <p><b>Multiple contacts:</b> a task can have several people, each with a “what I need from them” note — e.g. <i>Mrs Cohen — confirm the coach</i>, <i>David — collect the forms</i>. Add them in the Contacts section of the task.</p>
        <p>Use the colour-coded status buttons to move a task along, and “Move to” to re-file it to another area, project, or day.</p>
      </>
    ),
  },
  {
    id: 'projects', title: 'Projects, Phases & Ideas', tags: 'projects phases board timeline ideas brainstorm documents share',
    body: (
      <>
        <p>A <b>project</b> is a bigger outcome with a finish line. Open one and you get tabs: <b>Overview</b>, <b>Ideas</b>, <b>Board</b>, <b>Phases</b>, <b>Timeline</b>, <b>List</b> and <b>Documents</b>.</p>
        <p><b>Ideas tab (and the Ideas section on mobile):</b> a brainstorm pad for the project. Jot ideas fast; each one has three moves:</p>
        <ul>
          <li><b>Task</b> — promote it to a task on the project when you’re ready to act.</li>
          <li><b>✨ Brainstorm</b> — AI expands that one idea into several new follow-on ideas, added underneath for you to triage.</li>
          <li><b>Delete</b> — remove it. (Leaving an idea alone is “keep as idea” — it stays out of the task board until you promote it.)</li>
        </ul>
        <p>Click an idea to edit it. You can also share a read-only project link from the project header.</p>
      </>
    ),
  },
  {
    id: 'people', title: 'People', tags: 'people contacts relationships tiers calls followups',
    body: (
      <>
        <p>People is your relationship book. Contacts can be grouped into tiers (how often you want to stay in touch), and Daybook nudges you so a promise or a person never goes cold. Tasks linked to a person show their name; calls due surface in your morning brief.</p>
      </>
    ),
  },
  {
    id: 'collections', title: 'Notes & Collections (incl. AI Tools)', tags: 'collections trackers movies books subscriptions ai tools fill from web suggest group dedupe import export ratings',
    body: (
      <>
        <p>Collections are the things you <i>track</i> rather than <i>do</i> — watch-lists, subscriptions, notes, and any custom tracker you define in Settings. Each tracker has its own columns.</p>
        <p><b>AI Tools</b> is a built-in collection for cataloguing AI tools. It supports:</p>
        <ul>
          <li><b>Fill from web</b> — reads a tool’s name/site and fills “What it does”, Category, and a verified URL for the blank rows.</li>
          <li><b>Suggest</b> — recommends popular tools not yet on your list.</li>
          <li><b>Group by</b> Category or List, sort by any column (incl. Rating and Date added), and a per-row <b>duplicate</b> merge/delete.</li>
          <li>Categories include Email and Communication (for tools like Resend and Twilio).</li>
        </ul>
        <p>Every tracker also has Import (Excel), Export, and an Excel template.</p>
      </>
    ),
  },
  {
    id: 'calendar', title: 'Calendar & Calendar sync', tags: 'calendar sync google outlook apple subscribe feed ics',
    body: (
      <>
        <p>The <b>Calendar</b> page shows your dated tasks on a month or agenda view.</p>
        <p><b>Calendar sync</b> (Settings → Calendar sync) gives you a private link you add to Google, Outlook or Apple Calendar. Your dated Daybook tasks then show up there and refresh on their own (one-way: Daybook → your calendar). The exact “add from URL” steps for each provider are shown on that settings screen. Keep the link private; you can rotate or turn it off any time.</p>
      </>
    ),
  },
  {
    id: 'brief', title: 'Morning brief & Telegram actions', tags: 'morning brief lunch nudges telegram buttons done tomorrow next week digest',
    body: (
      <>
        <p>Daybook can push a <b>morning brief</b> (and a lighter lunch check-in) to Telegram or Slack at your set time — it lists everything due today and overdue.</p>
        <p>On Telegram, each task in the brief has buttons: <b>✓ Done</b>, <b>→ Tomorrow</b>, <b>→ Next week</b>. Tap one and the task updates in Daybook instantly, so you can action your day straight from the chat.</p>
        <p>Set your timezone and brief time in Settings → Morning brief &amp; nudges.</p>
      </>
    ),
  },
  {
    id: 'reports', title: 'Reports', tags: 'reports kpi dashboard exceptions',
    body: <p>Reports gives you a dashboard: a key summary (open, overdue, due this week, done this week, on-time %, needs-attention), with clickable drill-throughs into the actual tasks behind each number.</p>,
  },
  {
    id: 'settings', title: 'Settings', tags: 'settings theme channels areas categories tiers capacity',
    body: (
      <>
        <p>Settings is the control room: themes and display scale, your areas and categories, relationship tiers, daily capacity and call goals, channel connections (Telegram/Slack/SMS), Calendar sync, and the morning/lunch reminders. Sensible defaults ship out of the box; everything is overridable.</p>
      </>
    ),
  },
]

export default function HelpPage() {
  const [q, setQ] = useState('')
  const ql = q.trim().toLowerCase()
  const topics = ql
    ? TOPICS.filter(t => (t.title + ' ' + (t.tags ?? '')).toLowerCase().includes(ql))
    : TOPICS
  const [open, setOpen] = useState<string | null>(TOPICS[0].id)

  return (
    <div className="grid grid-cols-1 gap-4 max-w-3xl">
      <div className="relative">
        <Search className="h-4 w-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
        <Input value={q} onChange={e => setQ(e.target.value)} placeholder="Search the manual…" className="h-9 pl-8 bg-card" />
      </div>
      <p className="text-[12px] text-muted-foreground -mt-2">A plain-language guide to everything Daybook does. Kept up to date as new features ship.</p>

      {/* Downloadable, print-ready guide — a beautifully designed version users can open or save as PDF. */}
      <section className="rounded-lg border border-border bg-card shadow-sm overflow-hidden">
        <div className="flex items-center gap-3 px-4 py-3.5" style={{ background: 'linear-gradient(100deg, hsl(17 63% 47% / 0.10), transparent)' }}>
          <div className="h-10 w-10 grid place-items-center rounded-lg bg-primary/12 text-primary shrink-0"><BookOpen className="h-5 w-5" /></div>
          <div className="min-w-0 flex-1">
            <div className="font-display text-[15px] font-semibold leading-tight">Daybook — User &amp; Setup Guide</div>
            <div className="text-[12px] text-muted-foreground">The full illustrated guide: using Daybook, and connecting your Telegram, AI and calendar. Read it here or download a PDF.</div>
          </div>
          <div className="flex gap-2 shrink-0">
            <a href="/daybook-guide.html" target="_blank" rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-border bg-background text-[12.5px] font-medium hover:bg-accent">
              <ExternalLink className="h-3.5 w-3.5" />View
            </a>
            <a href="/daybook-guide.pdf" download
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-primary bg-primary text-primary-foreground text-[12.5px] font-medium hover:brightness-105">
              <Download className="h-3.5 w-3.5" />PDF
            </a>
          </div>
        </div>
      </section>

      {topics.length === 0 &&<p className="text-[13px] text-muted-foreground italic">Nothing matches “{q}”. Try another word.</p>}

      {topics.map(t => {
        const isOpen = ql ? true : open === t.id
        return (
          <section key={t.id} className="border border-border bg-card rounded-lg shadow-sm overflow-hidden">
            <button
              onClick={() => setOpen(o => (o === t.id ? null : t.id))}
              className={cn('w-full flex items-center justify-between px-4 py-3 text-left', isOpen && 'border-b border-border')}
            >
              <span className="font-display text-[15px] font-semibold">{t.title}</span>
              <span className="text-muted-foreground text-[12px]">{isOpen ? '–' : '+'}</span>
            </button>
            {isOpen && (
              <div className="px-4 py-3 text-[13.5px] leading-relaxed text-foreground/90 [&_p]:mb-2 [&_ul]:mb-2 [&_ul]:ml-4 [&_ul]:list-disc [&_li]:mb-1 [&_b]:text-foreground [&_code]:rounded [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:text-[12px]">
                {t.body}
              </div>
            )}
          </section>
        )
      })}
    </div>
  )
}
