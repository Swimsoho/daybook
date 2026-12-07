import type React from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'

// Shows the AI "Analyze" result in a dialog. Shared by project ideas (ProjectDetail) and task
// notes (TaskDetail / mobile TaskDetailSheet) so the render + Copy/Save actions live in one place.

// Lightweight markdown render for the AI analysis (## headings, - bullets, paragraphs) — no
// dependency; the analysis is short and controlled by our own prompt.
export function AnalysisBody({ text }: { text: string }) {
  const lines = text.split('\n')
  const out: React.ReactNode[] = []
  let bullets: string[] = []
  const flush = (key: string) => {
    if (!bullets.length) return
    out.push(<ul key={key} className="list-disc pl-5 my-1.5 grid gap-1">{bullets.map((b, i) => <li key={i} className="text-[13px] leading-snug">{b}</li>)}</ul>)
    bullets = []
  }
  lines.forEach((raw, i) => {
    const l = raw.trim()
    if (/^#{1,6}\s/.test(l)) { flush(`b${i}`); out.push(<h4 key={i} className="font-display text-[13.5px] font-semibold uppercase tracking-wide text-primary mt-3 first:mt-0">{l.replace(/^#{1,6}\s/, '')}</h4>) }
    else if (/^[-*]\s/.test(l)) { bullets.push(l.replace(/^[-*]\s/, '')) }
    else if (l === '') { flush(`b${i}`) }
    else { flush(`b${i}`); out.push(<p key={i} className="text-[13px] leading-snug my-1">{l}</p>) }
  })
  flush('end')
  return <div>{out}</div>
}

export function AnalysisDialog({ data, onClose, onSave, saveLabel = 'Save to project notes' }: {
  data: { title: string; text: string } | null
  onClose: () => void
  onSave: () => void
  saveLabel?: string
}) {
  return (
    <Dialog open={!!data} onOpenChange={o => { if (!o) onClose() }}>
      <DialogContent className="sm:max-w-[600px]">
        <DialogHeader><DialogTitle className="font-display text-lg leading-snug">AI analysis — {data?.title}</DialogTitle></DialogHeader>
        <div className="max-h-[60vh] overflow-y-auto pr-1">{data ? <AnalysisBody text={data.text} /> : null}</div>
        <DialogFooter>
          <Button variant="ghost" onClick={() => { if (data) navigator.clipboard?.writeText(data.text); toast.success('Copied') }} className="mr-auto">Copy</Button>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button onClick={onSave}>{saveLabel}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
