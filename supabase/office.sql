-- Dec 2 2026: Advisor Office (lib/office.js, /advisors/ "Office" tabs). A career office's back end: employer events,
-- outreach, contacts, ideas and student experiences, in one shared workspace per office. Owner (Adam) after Alyssa
-- Rametta (VT ME advising) showed her Google Sheet: "make it the back end of the entire school… applicable for everybody".
-- Private: service role only, the API checks that the reader is verified staff at that school (or invited).
create table if not exists adv_books (
  id text primary key,                  -- random, server-made
  school integer not null,              -- IPEDS unitid of the office's school
  name text not null,                   -- "ME Career Advising"
  owner text not null,                  -- creator's Clerk id (never sent to the browser)
  members jsonb not null default '[]'::jsonb,   -- Clerk ids invited (visibility 'invite')
  visibility text not null default 'school',    -- 'school' = every verified staff member at that school · 'invite' = owner + members
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists adv_books_school on adv_books (school);

create table if not exists adv_rows (
  id text primary key,
  book_id text not null references adv_books(id) on delete cascade,
  sheet text not null,                  -- events | outreach | contacts | ideas | experiences
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by text                       -- Clerk id (the API sends a name instead)
);
create index if not exists adv_rows_book on adv_rows (book_id, sheet);

alter table adv_books enable row level security;
alter table adv_rows enable row level security;
