// "Analyze with AI" on a project idea — takes one idea (plus the project's name/outcome) and asks
// Claude for a concrete "how to actually pursue this" analysis: the play, first steps, business
// model & economics, go-to-market, and key risks. Returns markdown the client shows in a dialog
// (and can save to the project notes). Same ANTHROPIC_API_KEY secret as the other AI functions.
//
// Called via supabase.functions.invoke('idea-analyze', { body: { idea, project, outcome } }).

import { resolveUserAI, callLLM } from '../_shared/llm.ts'

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } })
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  const idea = String(body.idea ?? '').trim().slice(0, 600)
  const project = String(body.project ?? '').trim().slice(0, 200)
  const outcome = String(body.outcome ?? '').trim().slice(0, 500)
  if (!idea) return json({ error: 'Nothing to analyze — the idea is empty.' }, 200)

  const prompt = `You are a pragmatic startup and strategy advisor. Someone has an idea and wants to understand how to actually pursue it.

${project ? `Project: ${project}\n` : ''}${outcome ? `Goal: ${outcome}\n` : ''}Idea: ${idea}

Write a concise, concrete analysis of HOW to pursue this idea — specific to THIS idea, no generic filler. Use exactly these markdown sections (## headings), 2–4 tight bullet points each:
## The play
What this really is, and why it could work.
## How to do it
The first concrete steps, in order.
## Business model & economics
How it makes money and the unit economics to prove.
## Go-to-market
Who the first customers are and how to reach them.
## Key risks & what to validate first
What could kill it, and the cheapest test to de-risk it.

Keep the whole thing under ~320 words. Markdown only, start at the first heading, no preamble.`

  const { text = '', error } = await callLLM(await resolveUserAI(req), prompt, 1100)
  if (error) return json({ error: `Analyze service error: ${error}` }, 200)
  if (!text) return json({ ok: false, error: 'No analysis came back — try again.' }, 200)
  return json({ ok: true, analysis: text })
})
