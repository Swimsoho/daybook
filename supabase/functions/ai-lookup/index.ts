// "What does this do?" lookup for the AI Tools list (and any tracker with a URL + a short
// description + a category). Given a tool's name and URL, it asks Claude to check the live site and
// return a one-line "what it does" plus the single best-fitting category from the list's own
// options. The client fills those two cells — the same idea as the movie "Where to watch" lookup,
// but for any AI tool / website.
//
// Setup (Craig does this once — SAME key as "Suggest" recommendations and task research, nothing new):
//   • Reuses the ANTHROPIC_API_KEY Edge Function secret (see claude/daybook-movie-streaming-setup.md,
//     step 6b). If you've already set it, this works with no extra setup.
//   • Deploy it:  supabase functions deploy ai-lookup   (or paste in the dashboard)
//
// Called from the client via supabase.functions.invoke('ai-lookup', { body: { name, url, categories } }).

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

// A string that's already a web address (full URL or a bare domain like "make.com") → normalised URL.
function asUrl(s: string): string {
  const t = (s ?? '').trim()
  if (!t) return ''
  if (/^https?:\/\//i.test(t)) return t
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/\S*)?$/i.test(t)) return `https://${t}`
  return ''
}
// Confirm a URL actually loads (follow redirects) and return the final real address, else ''.
async function resolvesTo(u: string): Promise<string> {
  if (!u) return ''
  try {
    const r = await fetch(u, { method: 'GET', redirect: 'follow', signal: AbortSignal.timeout(8000) })
    return r.status < 400 ? (r.url || u) : ''
  } catch { return '' }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS })
  if (!ANTHROPIC_KEY) {
    return json({ error: 'Lookup needs an Anthropic API key. Set the ANTHROPIC_API_KEY Edge Function secret (see claude/daybook-movie-streaming-setup.md, step 6b).' }, 200)
  }

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  const name = String(body.name ?? '').trim().slice(0, 200)
  const url = String(body.url ?? '').trim().slice(0, 300)
  const categories: string[] = Array.isArray(body.categories) ? body.categories.map((c: unknown) => String(c)).slice(0, 60) : []
  if (!name && !url) return json({ error: 'Nothing to look up — needs a name or a URL.' }, 200)

  const catList = categories.length ? categories.join(', ') : '(no fixed list — use a short sensible category)'
  const prompt = `You are cataloguing an AI / software tool for a personal list.

Tool: ${name || url}${url && url !== name ? `\nWebsite: ${url}` : ''}

Use the web_search tool to check what this tool actually is if you are not sure. Then return STRICT JSON only, no prose, no code fences, exactly:
{"what": "<one plain sentence, max ~14 words, what it does for a user>", "category": "<best fit>", "url": "<the tool's official homepage as a full https:// URL>"}

For "category", choose the SINGLE best match from this exact list (copy the text verbatim): ${catList}.
If genuinely none fit, use the closest. Never invent a category outside the list when a list is given.`

  let resp: any
  try {
    resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: { 'x-api-key': ANTHROPIC_KEY, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
        messages: [{ role: 'user', content: prompt }],
      }),
    }).then(r => r.json())
  } catch (e) {
    return json({ error: `Lookup service unreachable: ${String((e as Error).message ?? e)}` }, 200)
  }
  if (resp?.error) return json({ error: `Lookup service error: ${resp.error?.message ?? JSON.stringify(resp.error)}` }, 200)

  const blocks: any[] = Array.isArray(resp?.content) ? resp.content : []
  const text = blocks.filter(b => b?.type === 'text').map(b => String(b.text ?? '')).join('').trim()
  // Pull the JSON object out of the reply (tolerate stray prose or code fences around it).
  const m = text.match(/\{[\s\S]*\}/)
  if (!m) return json({ ok: false, error: 'No answer came back — try again.' }, 200)
  let parsed: any
  try { parsed = JSON.parse(m[0]) } catch { return json({ ok: false, error: 'Could not read the lookup result — try again.' }, 200) }

  const what = String(parsed.what ?? '').trim().slice(0, 300)
  // URL: prefer an address the user already gave (name/url is itself a link) over the model's guess,
  // then VERIFY it actually loads and keep the final real address. Falls back to the model's URL,
  // also verified. Blank if nothing resolves — better empty than a dead/wrong link.
  let modelUrl = String(parsed.url ?? '').trim().slice(0, 300)
  if (modelUrl && !/^https?:\/\//i.test(modelUrl)) modelUrl = `https://${modelUrl}`
  const given = asUrl(url) || asUrl(name)
  let finalUrl = await resolvesTo(given)
  if (!finalUrl && modelUrl && modelUrl !== given) finalUrl = await resolvesTo(modelUrl)
  let category = String(parsed.category ?? '').trim()
  // Snap to the exact option text (case-insensitive) when a list was supplied; blank if no match.
  if (categories.length) {
    const hit = categories.find(c => c.toLowerCase() === category.toLowerCase())
    category = hit ?? ''
  }
  return json({ ok: true, what, category, url: finalUrl })
})
