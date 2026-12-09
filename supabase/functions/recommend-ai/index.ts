// "What should I use?" for the AI Tools list. The user describes what they're trying to accomplish
// in plain words, and this returns the best AI tools for that job — each with a one-line what-it-does,
// a reason it fits, its category and homepage. Tools already on the user's list are flagged so they
// can see what they already have vs. what's new to add.
//
// Setup (same key as "Fill from web" / "Suggest" / task research — nothing new):
//   • Reuses the ANTHROPIC_API_KEY Edge Function secret.
//   • Deploy:  supabase functions deploy recommend-ai
//
// Called via supabase.functions.invoke('recommend-ai', { body: { goal, categories, owned } }).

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
const nrm = (s: string) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '')

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (!ANTHROPIC_KEY) {
    return json({ error: 'Recommendations need an Anthropic API key. Set the ANTHROPIC_API_KEY Edge Function secret (see claude/daybook-movie-streaming-setup.md, step 6b).' }, 200)
  }

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  const goal = String(body.goal ?? '').trim().slice(0, 1000)
  const categories: string[] = Array.isArray(body.categories) ? body.categories.map((c: unknown) => String(c)).slice(0, 80) : []
  const owned: string[] = Array.isArray(body.owned) ? body.owned.map((c: unknown) => String(c)).slice(0, 400) : []
  if (!goal) return json({ error: 'Describe what you want to accomplish first.' }, 200)

  const catList = categories.length ? categories.join(', ') : '(no fixed list — use a short sensible category)'
  const ownedList = owned.length ? owned.slice(0, 120).join(', ') : '(none yet)'
  const prompt = `A user wants a recommendation for which AI tool to use for a specific goal.

THE USER'S GOAL (in their own words):
"${goal}"

Recommend the 3-6 BEST AI tools for this exact goal, best first. Favour well-known, currently available, reputable tools. Use the web_search tool to confirm a tool exists, what it does now, and its official homepage when you are unsure. Prefer a few strong, genuinely-fitting picks over a long weak list.

Tools the user ALREADY has on their list (match loosely by name): ${ownedList}

Return STRICT JSON only — no prose, no code fences — exactly:
{"recommendations":[{"name":"<tool name>","what":"<one plain sentence, max ~14 words, what it does>","why":"<one sentence: why it fits THIS goal specifically>","category":"<best fit>","url":"<official homepage as full https:// URL>"}]}

For "category", choose the SINGLE best match from this exact list (copy verbatim): ${catList}. If none truly fit, use the closest. Order the array best-first.`

  let resp: any
  try {
    resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1200,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 5 }],
        messages: [{ role: 'user', content: prompt }],
      }),
    }).then(r => r.json())
  } catch (e) {
    return json({ error: `Recommendation service unreachable: ${String((e as Error).message ?? e)}` }, 200)
  }
  if (resp?.error) return json({ error: `Recommendation service error: ${resp.error?.message ?? JSON.stringify(resp.error)}` }, 200)

  const blocks: any[] = Array.isArray(resp?.content) ? resp.content : []
  const text = blocks.filter(b => b?.type === 'text').map(b => String(b.text ?? '')).join('').trim()
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return json({ ok: false, error: 'No answer came back — try again.' }, 200)
  let parsed: any
  try { parsed = JSON.parse(m[0]) } catch { return json({ ok: false, error: 'Could not read the result — try again.' }, 200) }

  const ownedSet = new Set(owned.map(nrm))
  const catLower = categories.map(c => c.toLowerCase())
  const recs = (Array.isArray(parsed.recommendations) ? parsed.recommendations : []).slice(0, 8).map((r: any) => {
    let url = String(r.url ?? '').trim().slice(0, 300)
    if (url && !/^https?:\/\//i.test(url)) url = `https://${url}`
    let category = String(r.category ?? '').trim()
    if (categories.length) {
      const i = catLower.indexOf(category.toLowerCase())
      category = i >= 0 ? categories[i] : ''
    }
    const name = String(r.name ?? '').trim().slice(0, 120)
    return {
      name,
      what: String(r.what ?? '').trim().slice(0, 300),
      why: String(r.why ?? '').trim().slice(0, 300),
      category,
      url,
      owned: ownedSet.has(nrm(name)),
    }
  }).filter((r: any) => r.name)

  return json({ ok: true, recommendations: recs })
})
