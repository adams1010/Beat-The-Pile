-- Dec 10 2026 (security lockdown): every owner action is written down (who, what, which record, from where).
-- lib/adminlog.js writes a row BEFORE each owner action runs, so attempts by non-owners show up too (allowed=false).
-- Private: RLS on with no policies = service role only. Rows are never edited; delete old ones by hand if ever needed.
create table if not exists admin_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  actor text not null,              -- Clerk id of the person who asked
  action text not null,             -- e.g. biz_admin_review, admin_delete_account, admin_suspend
  target text,                      -- the record it points at (an id, key or slug), never a body or an email
  ip text,
  allowed boolean                   -- null = not checked yet when the row was written
);
create index if not exists admin_log_at on admin_log (at desc);
alter table admin_log enable row level security;
revoke all on admin_log from anon, authenticated;
