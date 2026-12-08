// Connects a user's OWN Telegram bot to their Daybook account. The user creates a bot with
// @BotFather, pastes the token here; this validates it (getMe), sets that bot's webhook to point
// at telegram-inbound with a per-user secret, and stores token + secret + @username on their
// profile. From then on, messaging their bot files captures into their account and the morning
// brief's buttons work — all routed by the secret Telegram echoes back on each update.
//
// Called via supabase.functions.invoke('telegram-connect', { body: { botToken } | { disconnect: true } }).
// verify_jwt stays on (default) — the caller must be the signed-in user whose profile we update.

import { createClient } from 'npm:@supabase/supabase-js@2'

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

  const url = Deno.env.get('SUPABASE_URL')!
  const auth = req.headers.get('Authorization') ?? ''
  const anon = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u } = await anon.auth.getUser()
  const uid = u?.user?.id
  if (!uid) return json({ error: 'Not signed in.' }, 401)
  const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }

  if (body.disconnect) {
    const { data: prof } = await admin.from('profiles').select('telegram_bot_token').eq('id', uid).maybeSingle()
    const tok = prof?.telegram_bot_token
    if (tok) await fetch(`https://api.telegram.org/bot${tok}/deleteWebhook`).catch(() => {})
    await admin.from('profiles').update({ telegram_bot_token: null, telegram_webhook_secret: null, telegram_bot_username: null }).eq('id', uid)
    return json({ ok: true, disconnected: true })
  }

  const botToken = String(body.botToken ?? '').trim()
  if (!botToken) return json({ error: 'Paste the bot token you got from @BotFather.' })
  if (!/^\d+:[\w-]+$/.test(botToken)) return json({ error: 'That doesn’t look like a bot token. It should look like 123456789:AA… — copy the whole thing from @BotFather.' })

  // Validate the token and read the bot's @username.
  const me = await fetch(`https://api.telegram.org/bot${botToken}/getMe`).then(r => r.json()).catch(() => null)
  if (!me?.ok) return json({ error: 'Telegram rejected that token — check you copied the whole token from @BotFather.' })
  const username = me.result?.username ? `@${me.result.username}` : ''

  // Per-user webhook secret: Telegram echoes it back on every update, which is how telegram-inbound
  // tells whose account an update belongs to.
  const secret = crypto.randomUUID().replace(/-/g, '')
  const webhookUrl = `${url}/functions/v1/telegram-inbound`
  const sw = await fetch(`https://api.telegram.org/bot${botToken}/setWebhook`, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ url: webhookUrl, secret_token: secret, allowed_updates: ['message', 'callback_query'], drop_pending_updates: true }),
  }).then(r => r.json()).catch(() => null)
  if (!sw?.ok) return json({ error: `Couldn’t set the Telegram webhook: ${sw?.description ?? 'unknown error'}` })

  const { error } = await admin.from('profiles')
    .update({ telegram_bot_token: botToken, telegram_webhook_secret: secret, telegram_bot_username: username })
    .eq('id', uid)
  if (error) return json({ error: 'Set the webhook but failed to save it to your profile — try again.' })

  return json({ ok: true, username })
})
