-- Dec 11 2026 (Adam: "Site checkout + pay by invoice"): career fair packages paid with Stripe (lib/payments.js).
-- One row per checkout or invoice, written as pending BEFORE Stripe is called; it turns paid only when Stripe says so
-- (packages page check right after checkout + the daily /api/remind cron). A paid row with until >= today IS the placement on /fair.
-- mode = which Stripe key made it ("test" rows never show on the live site). Private: RLS on, no policies = service role only.
create table if not exists fair_orders (
  id uuid primary key,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  company_key text not null,        -- the company page's employers.clerk_user_id (shared by its team), never sent to the browser
  bought_by text not null,          -- Clerk id of the teammate who pressed the button
  slug text not null,               -- the public /co/<slug>
  tier text not null,               -- featured | spotlight | season (business/packages.json)
  fair text,                        -- fairs.json id (Featured, Spotlight)
  school text,                      -- IPEDS unitid (Campus season)
  term text,                        -- "Spring 2027" (Campus season)
  label text not null,              -- what the receipt says
  amount_cents integer not null,    -- before tax
  method text not null check (method in ('card', 'invoice')),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired', 'void', 'refunded')),
  mode text not null check (mode in ('test', 'live')),
  until date not null,              -- last day the placement shows (the fair, or the last fair that term)
  stripe_id text,                   -- cs_... (checkout) or in_... (invoice)
  stripe_customer text,
  url text,                         -- the Stripe invoice / receipt page
  po text,
  paid_at timestamptz
);
create index if not exists fair_orders_company on fair_orders (company_key, created_at desc);
create index if not exists fair_orders_live on fair_orders (status, until);
create index if not exists fair_orders_fair on fair_orders (fair, tier, status);
alter table fair_orders enable row level security;
revoke all on fair_orders from anon, authenticated;
