-- Dec 1 2026 (Maddox: "if anyone has Virginia Tech on their profile change it to Virginia Polytechnic…, so there is only one
-- of the same school"). One-time fix for profiles saved before cleanProfile started saving typed aliases as the official
-- IPEDS name. Run once in the Supabase SQL editor. Bumps version so a save in flight re-reads instead of writing over it.
update user_jobs
set profile = profile || jsonb_build_object('school', 'Virginia Polytechnic Institute and State University', 'schoolId', 233921),
    version = coalesce(version, 0) + 1,
    updated_at = now()
where lower(btrim(profile->>'school')) in ('virginia tech', 'vt', 'va tech', 'virginia polytechnic institute',
        'virginia polytechnic institute & state university', 'virginia polytechnic institute and state university')
  and profile->>'school' is distinct from 'Virginia Polytechnic Institute and State University'
returning clerk_user_id is not null as changed;
