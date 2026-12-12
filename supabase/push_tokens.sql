-- Dec 11: phone push tokens for the Beat the Pile app (lib/push.js). One row per phone; a token belongs to one account.
-- Server-only (service key). RLS on with no policies = the browser/anon key can't read or write it.
create table if not exists push_tokens (
  token          text primary key,
  clerk_user_id  text not null,
  platform       text,
  created_at     timestamptz not null default now(),
  last_seen_at   timestamptz not null default now()
);
create index if not exists push_tokens_user on push_tokens (clerk_user_id);
alter table push_tokens enable row level security;
