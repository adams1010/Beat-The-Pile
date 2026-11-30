-- Nov 30 2026: Booth QR + lead list. A student who met a company at a fair taps "Share my profile" on /co/<slug>
-- (the company's booth QR opens /co/<slug>?met=<fair id>). One row per company page + student + fair.
-- `shared` = exactly what the student agreed to share at that moment (name, school, major, grad, profile link, and
-- email / resume link only when they ticked them). Service role only: the API is the only way in.
create table if not exists fair_leads (
  id bigserial primary key,
  employer_key text not null,          -- employers.clerk_user_id of the page whose QR was scanned
  student_id text not null,            -- the student's Clerk id (never sent to the browser)
  fair_id text not null default '',    -- '' = met them, not at a fair we list
  shared jsonb not null default '{}'::jsonb,
  note text,                           -- the recruiter's own note
  created_at timestamptz not null default now(),
  unique (employer_key, student_id, fair_id)
);
create index if not exists fair_leads_employer on fair_leads (employer_key, created_at desc);
create index if not exists fair_leads_student on fair_leads (student_id);
alter table fair_leads enable row level security;
