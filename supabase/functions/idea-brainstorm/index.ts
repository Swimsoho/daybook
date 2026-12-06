// "Brainstorm this" on a project idea — takes one idea (plus the project's name/outcome for context)
// and asks Claude to expand it into a handful of concrete, distinct follow-on ideas / angles / next
// steps. The client adds each one back as a new idea under the project, so you can then triage them
// (promote to tasks, keep, or delete). Same ANTHROPIC_API_KEY secret as the other AI functions.
//
// Called via supabase.functions.invoke('idea-brainstorm', { body: { idea, project, outcome } }).

const ANTHROPIC_KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const MODEL = Deno.env.get('RESEARCH_MODEL') || 'claude-haiku-4-5'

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
  if (!ANTHROPIC_KEY) {
    return json({ error: 'Brainstorm needs an Anthropic API key. Set the ANTHROPIC_API_KEY Edge Function secret.' }, 200)
  }

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  const idea = String(body.idea ?? '').trim().slice(0, 500)
  const project = String(body.project ?? '').trim().slice(0, 200)
  const outcome = String(body.outcome ?? '').trim().slice(0, 500)
  if (!idea) return json({ error: 'Nothing to brainstorm — the idea is empty.' }, 200)

  const prompt = `You are a sharp product & strategy brainstorming partner. Expand one idea into concrete next moves.

${project ? `Project: ${project}\n` : ''}${outcome ? `Goal: ${outcome}\n` : ''}The idea: ${idea}

Give 5 distinct, concrete follow-on ideas, angles, or next steps that build on this idea — the kind a smart teammate would add in a brainstorm. Each must be a short actionable phrase (max ~12 words), specific to this idea, not generic filler. No numbering, no duplicates of the original.
Return STRICT JSON only, no prose, no code fences: {"ideas": ["...", "...", "...", "...", "..."]}`

  let resp: any
  try {
    resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({ model: MODEL, max_tokens: 600, messages: [{ role: 'user', content: prompt }] }),
    }).then(r => r.json())
  } catch (e) {
    return json({ error: `Brainstorm service unreachable: ${String((e as Error).message ?? e)}` }, 200)
  }
  if (resp?.error) return json({ error: `Brainstorm service error: ${resp.error?.message ?? JSON.stringify(resp.error)}` }, 200)

  const blocks: any[] = Array.isArray(resp?.content) ? resp.content : []
  const text = blocks.filter(b => b?.type === 'text').map(b => String(b.text ?? '')).join('').trim()
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return json({ ok: false, error: 'No brainstorm came back — try again.' }, 200)
  let parsed: any
  try { parsed = JSON.parse(m[0]) } catch { return json({ ok: false, error: 'Could not read the brainstorm result — try again.' }, 200) }
  const ideas = (Array.isArray(parsed.ideas) ? parsed.ideas : [])
    .map((s: unknown) => String(s ?? '').trim().slice(0, 200))
    .filter(Boolean)
    .slice(0, 8)
  return json({ ok: true, ideas })
})
