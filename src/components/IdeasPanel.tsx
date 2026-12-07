import { useState } from 'react'
import { Loader2, Lightbulb, Microscope, Plus, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ProjectIdea } from '@/lib/model'

// A jot-list of ideas/notes, each kept as an idea or promoted. Used for project ideas (with
// Brainstorm + nesting) and for task notes (no Brainstorm, flat). Lives in its own file so both
// ProjectDetail and tasks.tsx can import it without a circular dependency.
export function IdeasPanel({ ideas, onAdd, onEdit, onDelete, onMakeTask, onBrainstorm, onAnalyze, placeholder, makeTaskLabel = 'Task' }: {
  ideas: ProjectIdea[]
  onAdd: (text: string) => void
  onEdit: (id: string, text: string) => void
  onDelete: (id: string) => void
  onMakeTask: (id: string) => void
  onBrainstorm?: (idea: ProjectIdea) => Promise<void>
  onAnalyze?: (idea: ProjectIdea) => Promise<void>
  placeholder?: string
  makeTaskLabel?: string
}) {
  const [text, setText] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [analyzeId, setAnalyzeId] = useState<string | null>(null)
  const add = () => { const t = text.trim(); if (!t) return; onAdd(t); setText('') }
  const brainstorm = async (i: ProjectIdea) => { if (!onBrainstorm) return; setBusyId(i.id); try { await onBrainstorm(i) } finally { setBusyId(null) } }
  const analyze = async (i: ProjectIdea) => { if (!onAnalyze) return; setAnalyzeId(i.id); try { await onAnalyze(i) } finally { setAnalyzeId(null) } }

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
          placeholder={placeholder ?? 'Jot an idea… (Enter to add, Shift+Enter for a new line)'}
          rows={2}
          className="flex-1 rounded-md border border-input bg-background px-2.5 py-1.5 text-[13px] outline-none focus:border-primary resize-y"
        />
        <Button size="sm" className="h-8 shrink-0" onClick={add}><Plus className="h-3.5 w-3.5 mr-1" />Add</Button>
      </div>
      {flat.length === 0 ? (
        <p className="text-[12.5px] text-muted-foreground italic">Nothing here yet — jot notes and ideas, then promote the good ones.</p>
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
                {onBrainstorm ? (
                  <button onClick={() => brainstorm(i)} disabled={!!busyId} title="Brainstorm — expand this idea into several follow-on ideas nested under it" className="shrink-0 inline-flex items-center gap-1 rounded-sm border border-[hsl(265_50%_55%)]/40 bg-[hsl(265_50%_55%)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[hsl(265_45%_45%)] hover:bg-[hsl(265_50%_55%)] hover:text-white transition-colors disabled:opacity-50">
                    {busyId === i.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Sparkles className="h-3 w-3" />}Brainstorm
                  </button>
                ) : null}
                {onAnalyze ? (
                  <button onClick={() => analyze(i)} disabled={!!analyzeId} title="Analyze with AI — a concrete how-to: the play, first steps, business model, go-to-market and risks" className="shrink-0 inline-flex items-center gap-1 rounded-sm border border-[hsl(205_55%_45%)]/40 bg-[hsl(205_55%_45%)]/10 px-1.5 py-0.5 text-[11px] font-medium text-[hsl(205_50%_38%)] hover:bg-[hsl(205_55%_45%)] hover:text-white transition-colors disabled:opacity-50">
                    {analyzeId === i.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Microscope className="h-3 w-3" />}Analyze
                  </button>
                ) : null}
                <button onClick={() => onMakeTask(i.id)} title={childCount ? `Make a task — its ${childCount} follow-on idea${childCount > 1 ? 's' : ''} come in as sub-items` : 'Promote this note to a task'} className="shrink-0 inline-flex items-center gap-1 rounded-sm border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[11px] font-medium text-primary hover:bg-primary hover:text-primary-foreground transition-colors">
                  <Plus className="h-3 w-3" />{makeTaskLabel}{childCount ? ` +${childCount}` : ''}
                </button>
                <button onClick={() => onDelete(i.id)} title={childCount ? 'Delete this and its follow-ons' : 'Delete this'} className="shrink-0 mt-0.5 text-muted-foreground hover:text-[hsl(8_60%_45%)] transition-colors">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">
        {onBrainstorm
          ? <>Click an idea to edit it. <b>Brainstorm</b> nests follow-on ideas under it; <b>Task</b> promotes it — and a parent’s follow-ons come along as the task’s sub-items. Ideas stay separate from tasks until you promote them.</>
          : <>Click a note to edit it. <b>{makeTaskLabel}</b> promotes it to a subtask. Notes stay as ideas until you promote them.</>}
      </p>
    </div>
  )
}
