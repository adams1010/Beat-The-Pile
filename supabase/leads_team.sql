-- Nov 30 2026: pipeline stages + "scanned by" for team lead lists (lib/leads.js). Adds two nullable columns; nothing else changes.
-- Until this runs, leads still save (by_user is skipped) and choosing a stage says it needs one database update.
alter table public.fair_leads add column if not exists stage text;
alter table public.fair_leads add column if not exists by_user text;
create index if not exists fair_leads_rsvp on public.fair_leads (employer_key, fair_id) where via = 'rsvp';
