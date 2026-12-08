-- Per-user "bring your own bot / key" integration columns.
--
-- Telegram: each user now connects THEIR OWN bot (token from @BotFather) instead of a single
-- shared Daybook bot. telegram-connect validates the token, sets that bot's webhook with a
-- per-user secret, and stores all three here. telegram-inbound routes an incoming update to the
-- right account by matching the secret Telegram echoes back in the X-Telegram-Bot-Api-Secret-Token
-- header. telegram_chat_id (added in 0002) is still filled on first message, for proactive pushes.
--
-- AI: a user can connect their own provider key (Grok / OpenAI / Anthropic) so the AI features
-- run on their key; when unset, the functions fall back to the built-in ANTHROPIC_API_KEY.
-- These are the user's own secrets in their own profile row (RLS already scopes profiles so a
-- user only ever reads/writes their own), and the edge functions read them with the service role.
alter table profiles add column if not exists telegram_bot_token text;
alter table profiles add column if not exists telegram_webhook_secret text;
alter table profiles add column if not exists telegram_bot_username text;
alter table profiles add column if not exists ai_provider text;   -- 'grok' | 'openai' | 'anthropic'
alter table profiles add column if not exists ai_api_key text;
alter table profiles add column if not exists ai_model text;      -- optional model override

-- Fast lookup of the account that owns an inbound Telegram update, by its webhook secret.
create index if not exists profiles_telegram_webhook_secret_idx on profiles (telegram_webhook_secret);
