-- Recruiter scanning + ATS (Nov 30 2026), on top of supabase/leads.sql (the booth QR table). Run once in Supabase →
-- SQL Editor. Safe to run twice. Only ADDS columns; nothing existing changes.
-- via:        "booth" (the student scanned your booth QR and chose to share) | "scan" (you scanned the student's QR)
-- rating:     the recruiter's 1-5 stars
-- scans:      how many times this student was scanned at this fair
-- ats_*:      what happened when the lead was sent to the company's ATS (Greenhouse / Lever / Ashby)
alter table fair_leads add column if not exists via text;
alter table fair_leads add column if not exists rating int;
alter table fair_leads add column if not exists scans int not null default 1;
alter table fair_leads add column if not exists updated_at timestamptz;
alter table fair_leads add column if not exists ats_kind text;
alter table fair_leads add column if not exists ats_id text;
alter table fair_leads add column if not exists ats_status text;
alter table fair_leads add column if not exists ats_error text;
alter table fair_leads add column if not exists ats_at timestamptz;

-- the company's ATS connection: { kind, sealed (AES-GCM, never sent to browsers), last4, auto, at, by }
alter table employers add column if not exists ats jsonb;
