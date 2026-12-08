// One place to call an LLM across Anthropic / OpenAI / Grok(xAI), and to resolve the signed-in
// caller's own provider + key from their profile. When a user hasn't connected their own key,
// callLLM falls back to the built-in ANTHROPIC_API_KEY secret (Craig's included AI). Imported by
// the plain text-generation functions (idea-brainstorm, idea-analyze, suggest-entries). The
// web-search functions (ai-lookup, task-research) stay on Anthropic directly — web search isn't
// portable across providers.

import { createClient } from 'npm:@supabase/supabase-js@2'

export type AIConfig = { provider: string; apiKey: string; model?: string }

const DEFAULT_MODEL: Record<string, string> = {
  grok: 'grok-2-latest',
  openai: 'gpt-4o-mini',
  anthropic: 'claude-haiku-4-5',
}

// Read the caller's own AI provider/key from their profile (service role, keyed by the JWT user).
// Returns null when none is set, so the caller falls back to the built-in key.
export async function resolveUserAI(req: Request): Promise<AIConfig | null> {
  const auth = req.headers.get('Authorization') ?? ''
  if (!auth) return null
  const url = Deno.env.get('SUPABASE_URL')!
  try {
    const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
    const { data: u } = await anon.auth.getUser()
    const uid = u?.user?.id
    if (!uid) return null
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const { data: prof } = await admin.from('profiles').select('ai_provider, ai_api_key, ai_model').eq('id', uid).maybeSingle()
    if (!prof?.ai_provider || !prof?.ai_api_key) return null
    return { provider: String(prof.ai_provider), apiKey: String(prof.ai_api_key), model: prof.ai_model ? String(prof.ai_model) : undefined }
  } catch { return null }
}

// A single chat completion. `ai` null → use the built-in Anthropic key. Returns { text } or { error }.
export async function callLLM(ai: AIConfig | null, prompt: string, maxTokens: number): Promise<{ text?: string; error?: string }> {
  const provider = ai?.provider ?? 'anthropic'
  const key = ai?.apiKey || Deno.env.get('ANTHROPIC_API_KEY') || ''
  if (!key) return { error: 'No AI key available. Connect your own under Settings → AI, or ask the admin to set the built-in key.' }
  const model = ai?.model || DEFAULT_MODEL[provider] || DEFAULT_MODEL.anthropic

  try {
    if (provider === 'anthropic') {
      const r = await fetch('https://api.anthropic.com/v1/messages', {
        method: 'POST',
        headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
        body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
      }).then(r => r.json())
      if (r?.error) return { error: `AI error: ${r.error?.message ?? JSON.stringify(r.error)}` }
      const blocks: any[] = Array.isArray(r?.content) ? r.content : []
      const text = blocks.filter(b => b?.type === 'text').map(b => String(b.text ?? '')).join('').trim()
      return { text }
    }
    // OpenAI and Grok(xAI) share the OpenAI chat-completions shape.
    const base = provider === 'grok' ? 'https://api.x.ai/v1' : 'https://api.openai.com/v1'
    const r = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'Authorization': `Bearer ${key}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model, max_tokens: maxTokens, messages: [{ role: 'user', content: prompt }] }),
    }).then(r => r.json())
    if (r?.error) return { error: `AI error: ${r.error?.message ?? JSON.stringify(r.error)}` }
    const text = String(r?.choices?.[0]?.message?.content ?? '').trim()
    return { text }
  } catch (e) {
    return { error: `AI service unreachable: ${String((e as Error).message ?? e)}` }
  }
}
