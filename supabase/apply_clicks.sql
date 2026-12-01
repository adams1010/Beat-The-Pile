-- Apply clicks (Dec 1 2026): how many times students opened an employer's own job page from /jobs. Totals only: one row
-- per day + company + job type, never who clicked. Run once in Supabase → SQL Editor. Safe to run twice.
-- Written by GET /api/listings?click=<listing id> (per-visitor limit); read by /bots → Audience (lib/audience.js).
create table if not exists apply_clicks (
  day        date not null default current_date,
  company_id text not null,
  kind       text not null,
  n          int  not null default 0,
  primary key (day, company_id, kind)
);
alter table apply_clicks enable row level security;

-- one atomic +1 (two clicks at the same moment never overwrite each other)
create or replace function click_add(p_company text, p_kind text) returns void
language sql security definer set search_path = public as $$
  insert into apply_clicks (day, company_id, kind, n) values (current_date, p_company, p_kind, 1)
  on conflict (day, company_id, kind) do update set n = apply_clicks.n + 1;
$$;
revoke all on function click_add(text, text) from public, anon, authenticated;
