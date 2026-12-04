-- Dec 4 2026: recruiters can draw on a student's resume after scanning them (business/scan). The strokes are saved on the
-- lead so the whole team sees them; the student's file never changes. One nullable column; nothing else changes. Safe to run twice.
alter table public.fair_leads add column if not exists marks jsonb;
