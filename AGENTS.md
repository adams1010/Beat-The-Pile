<!-- Same project guide as CLAUDE.md, for ChatGPT/Codex and other AI tools. If you change one, change both. -->

# Beat the Pile: read this first

**Beat the Pile** (www.beatthepile.com; also intern-iq-psi.vercel.app) helps **every student, any major**, land an internship and their first full-time job: real jobs pulled straight from each company's own job board, plus Career Fair Mode, My Season, Orbit and the Opening Radar. A second side serves employers (company pages, booth QR, scanning, leads, ATS) and career specialists/faculty (Advisor hub).
Owners: Adam Shiloni (VT ME) and Maddox (maddoxpotter), as CuzzoCore LLC. Vercel project and database keep the old "InternIQ" names; everything a person reads says "Beat the Pile". Repo adams1010/beat-the-pile is **public**.

This file = the rules that always apply + a map. Feature details and dated history live in `docs/notes/` (index at the bottom). **Before changing a feature, open its notes file** (or `grep -rn <name> docs/notes/`); it holds the exact behavior, past owner decisions and gotchas.

## Non-negotiables
- Never show a listing from a board the robot hasn't **proven** belongs to that company (proof rules: `docs/notes/jobs-bots-and-sources.md`). Never relax proof (name guesses on Workable/SmartRecruiters/etc. are OFF for that reason).
- Never fabricate stats, testimonials, reviews, clubs, fairs or companies. Every number is live data or cited; no AI-generated company lists. Example screens/people are labeled "Example". Data from schools, fairs and clubs always carries its source link.
- Estimates are labeled as estimates (match %, interview chance, resume scores, Radar dates, "Posted ~", pay guesses). **Never present estimated pay as posted pay**; only employer-posted pay counts as pay.
- Ask the owner before anything that sends messages as him, spends money, enters passwords, deletes data, or changes production data by hand.
- Never print or commit secrets (CRON_SECRET, Supabase, Clerk, Anthropic, OpenAI, Resend, ATS keys), `.env` files, real student data or email addresses (owners are matched by hash in `lib/admins.js`; `ADMIN_EMAILS` lives in Vercel).
- **Students are never charged.** Every student feature is free (Dec 1 decision); money comes only from employers (fair packages, recruiting tools) + the Careerjet widget. Founding-member lines stay but never name a price.
- Positioning: every major, never engineer-only copy. Lead with internships; never drop them.

## Respect other sites
- Honor robots.txt and access controls. Never route around a block (no proxies, other networks, logins, session tokens or private APIs). Examples kept out on purpose: Workday clusters answering 429, NEOGOV/governmentjobs, Boeing search, BrassRing, Paycom, Dayforce, Phenom `/widgets`, Swapcard/Handshake booth data, hiring.amazon.com.
- Don't hammer a site (e.g. never probe Northrop in a loop).
- Aggregators (Adzuna, Jooble, SimplifyJobs): employer **names only**, their listings are never shown. Careerjet: live browser widget only, never store, count, analyze or mix into our listings/totals; it loads only after analytics consent.
- Never use an unanchored `[a-z0-9-]+\.` regex on page text (huge pages freeze).

## Stack & hard limits
| Piece | Rule |
|---|---|
| Vercel (Pro since Nov 18) | Static pages + `api/*.js`. **Max 12 function files, we're AT 12**: add actions inside existing files (`api/me.js`, `api/discovery.js`, `api/listings.js`, `api/generate.js`), never a new file. Responses ≤ 4.5 MB. Count runs/day before adding any schedule that calls a Vercel API (CPU budget). |
| Supabase (`ancyjceciqendgahfqsd`) | REST via `lib/db.js`. PostgREST returns ≤1000 rows: use `db.selectAll*` for anything that grows; tables with no `id` (user_jobs, employers) must pass `order=clerk_user_id.asc`. Use keyset paging (`after=`), never deep OFFSETs. Write only what changed (the Nano DB times out on bulk rewrites). RLS on every table. |
| Clerk | Sign-in; `lib/auth.js` checks signature, expiry, issuer, azp. |
| GitHub Actions | Heavy bots + `probe.yml`. Every workflow declares `permissions:` (read-only unless it commits); third-party actions pinned by SHA. |
| Anthropic (Haiku) / OpenAI TTS | Every AI call goes through `callClaude()` / `callVoice()` in `lib/aiusage.js` (budget reservation, fails closed). `/api/generate` takes `{feature, input}` only: prompts are server templates. |

The workspace **can't reach company websites**: test against real sites by dispatching `probe.yml` on a branch (`gh api -X POST repos/adams1010/beat-the-pile/actions/workflows/probe.yml/dispatches -f ref=<branch> -f "inputs[code]=<async JS>"`), read `PROBE_RESULT` in the run log; `await import(process.cwd() + "/lib/….js")` works; use real `"\t"`/`"\n"` escapes.

## Privacy, data integrity, security
- Rate limits (`rateOk` → Postgres `rate_take`) and the AI budget **fail closed**.
- APIs never return raw DB errors; a failed load is 503/500 with a plain message, never an empty list that looks like "no jobs". Pages show "couldn't load" differently from "nothing found".
- `posted_on` (employer) ≠ `first_seen` (our robot); apply-speed stats use employer dates only.
- Concurrent writes: `user_jobs` only through `mutate()` (`lib/userdata.js`); `user_home` versioned in `api/usersync.js`; `fair_leads.marks` only through `patchLead()`; scorecard saves check `employers.updated_at`.
- The browser never sees Clerk ids (peer keys / handles instead). Aggregate counts about students show only groups of 3+ (owner Audience/admin views: counts only, no names/emails/ids).
- Private-by-design fields never reach public pages: `heard_from`, `invitedBy`, `recap`, raw scorecard, ATS keys (sealed), staff check data. `cleanBizProfile`/`cleanProfile` decide what's public; server-owned fields (`staffVerified`, `picks`, `founding`) can't be set by the client.
- Resume QR starts private; links are short-lived signed URLs. Unsubscribe: GET shows a button, only POST unsubscribes. Emails carry why-you-get-it + unsubscribe + CuzzoCore footer.
- Consent: PostHog and Careerjet only after `btpConsent.analytics()`; GPC/DNT honored. Never add a third-party font/CDN link (Geist, React, pdf.js, jsPDF, jsQR are self-hosted in `/fonts`, `/vendor`). pdf.js always `isEvalSupported: false`.
- Verified-only: only `verified` employers get Find talent, messages, scanning, leads, public `/co/` pages; only students with a public profile + "Let employers find me" are findable; faculty/staff are never in Find talent or founding. Teams = verified + same confirmed email domain. Owner admin actions are logged before they run (`lib/adminlog.js`).

## Look and copy (details: `docs/notes/design.md`)
- Navy `#060A2C`, lime `#B0F701` **only on dark**, dark lime `#4A7000` for actions on white, page `#EEF1F6`, white cards, font Geist (self-hosted), `tabular-nums` for numbers. Muted text `#5E6A80`; never `#94A3B8`/`#8590A6` text on light.
- Less-AI rules: no em dashes anywhere a person reads (titles use " | ", separators " · "), no drop shadows, no gradients (except skeleton shimmer + chart rings), no backdrop blur, no purple, radius 8–10px (pills stay on the student side), no hover lifts/animated arrows, no checkmark bullets in marketing lists, no icon-in-a-square cards, no "not X, it's Y" copy, no monospace/terminal font, no ALL-CAPS letter-spaced labels (sentence case), no emoji in UI (inline line icons, `btpic`; every page its own icon, no repeats).
- Business side: **never "free"/"no fee"/price-teasing wording**, never claim what Handshake lacks, never imply a school's endorsement, only promise features that exist. Lead with our own marks (navy frame, lime, orbit rings/planets); never a plain white console that looks like Handshake. 8px radius, no pill buttons there.
- Nothing wider than the phone: `overflow-x:clip` (never `hidden`) on html/body; flex text children `min-width:0`; grid columns `minmax(0,1fr)` (a bare `fr` fails `tests/overflow-test.mjs`); no `nowrap` on sentences; join " · " with `&nbsp;· `. `layout-check.yml` runs the overflow audit on every push.
- Pick lists: never a native `<datalist>`; use `/pick.js` (`btpPick.attach / multi / multiInput`, `data-pick`). Native selects >15 options become searchable automatically (`data-native` opts out).
- Resumes are file uploads (`/resume-file.js`), never paste boxes.
- No job counts on /jobs (the homepage keeps its total). No games on /fair. Choices the user made (school, fair, major, filters) stick until they change them; links show a thing once and never overwrite their pick. School touches never appear for employers.
- `pulse.companies` = companies with ANY open job (never "N internships from <that> companies").
- **New UI text → add it to all four `i18n/<lang>.json` (es/fr/de/nl)**; `tests/i18n-test.mjs` checks. Employer data is never translated; wrap fixed text in `data-noi18n`.

## Where things live
- **Homepage** = `src/home.jsx` → built `home.js` (`npm install && node scripts/build-home.mjs`, commit both; or push the .jsx alone and `build-home.yml` builds it). `index.html` is only the shell. Screens have hash URLs (`/#quiz`, …; `ROUTES`).
- **Every page** loads `/nav.js` (top bar, phone tab bar, account menu, bell, color engine, consent, pick.js, i18n, src tags) and `/feedback.js`. Student pages redirect employers to `/business/home/`.
- APIs: `api/listings.js` (jobs, summary, near, market, seo pages, about, clicks), `api/me.js` (everything per-user, business `biz_*`, leads, orbit, picks, office, admin), `api/discovery.js` (bots, robot endpoints, school adds), `api/generate.js` (AI features + voice), `api/sync.js` (`saveResult`), `api/discover.js`, `api/check-links.js`, `api/usersync.js`, `api/results.js`, `api/community.js`, `api/jobs.js`, `api/config.js`.
- Bots: `lib/bots.js` (`BOTS`, `botOn`, `logRun`), switches on `/bots`. Readers: `lib/fetchers/`. Finder/proof: `lib/discover.js`. Kinds/fields: `lib/fields.js` (keep `tests/fields-test.mjs` green; check rule moves on a live sample). Geocoder: `lib/geocode.js` (re-run the audit before shipping changes).
- Owner tools: `/owners/` (every page folder must be in its `PAGES`; `tests/control-center-test.mjs`), `/business/admin/`, `/bots`. Help center (`/help/`) answers must stay true to the notes; add a `/changelog/` line when shipping something students notice. Guides/report: edit `src/guides.mjs`, run `node scripts/build-seo.mjs` (`docs/SEO.md`).
- **Adding a reader:** fetcher in `lib/fetchers/` returning `[{sourceId,title,location,url,postedOn}]` → register in `fetchers/index.js` → `boardKey` in `lib/companies.js` → detection in `scanHtml` + a `verify…` proof in `lib/discover.js` → add to `NOW_READABLE` and bump `READERS_UPDATED_AT` in `api/discover.js` → skip list in `api/check-links.js` if links can't be checked like a page → offline test in `tests/` + `probe.yml` on a branch.
- **Adding a bot:** add to `BOTS`, check the switch, log runs, `bot_settings` row (else defaults on), `STALE_MIN` + icon in `bots/index.html`. GitHub bots read switches from `GET /api/discovery?bots=1` and report via `POST {action:"botlog"}` with CRON_SECRET.

## How we work (two people, one repo)
- Adam and Maddox (each with their own Claude) both push. GitHub `main` is the only truth. **Before editing:** `git fetch origin && git status`, `git pull --rebase origin main` if behind. **Before pushing:** pull --rebase again, `bash tests/run.sh`, then push. Never `--force`, never `reset --hard`/`checkout -- .` over others' commits, never "restore" a file from an older copy; conflicts keep BOTH sides (ask if unsure). Never override Maddox's work.
- Small commits pushed soon; big or overlapping work = branch + PR. Say what you're touching in the HQ task first.
- Commit as `adams1010 <286508602+adams1010@users.noreply.github.com>` (Maddox's Claude: his own name) and keep the Claude co-author trailer.
- Tests: `bash tests/run.sh` (offline, `tests/fakedb.mjs`). **Add a test for every bot/reader/API change.** Risky robot changes: branch + `probe.yml` first. Layout preview: `scripts/layout-preview.mjs` + `scripts/overflow-audit.mjs`; link audit `scripts/link-audit.mjs`.
- Windows: `.gitattributes` forces LF; build paths with `fileURLToPath(import.meta.url)`, never `new URL(…).pathname`. Adam's clone: `C:\Users\adams10\Downloads\GIthub\Beat-The-Pile` (Git Bash for tests).
- Also read `docs/HANDOFF.md` (open to-dos, how the owners like to work). Owner prefs: short bullets, honest pushback, visuals, small targeted changes, test before deploying.
- **Keep this file short.** New feature notes go in the matching `docs/notes/` file; only a rule that applies everywhere goes here.

## Notes index (open the file before working on that area)
| File | Open it when you touch |
|---|---|
| `docs/notes/platform.md` | stack/CPU history, privacy + AI + data-integrity details, legal/consent/accessibility, launch audit (paging, block/report, delete account), Supabase tables, security lockdown, sign-up emails to owners, owner control center |
| `docs/notes/design.md` | colors, widths, less-AI list, homepage build, pick lists, phone top/bottom bars |
| `docs/notes/student-pages.md` | /jobs (search deck, majors box, near/several places, grouping, Careerjet, categories), /grad, /clubs, /fair (school-first, route, walking mode), /season, /radar, /demo, /majors, /internship, /orbit, /u/ profile, nav + tab bar, languages, sign-up + roles, founding members, homepage map, overflow audit |
| `docs/notes/student-features.md` | homepage Tools column + "New internships"/fairs, Tools menu (8 items), swipe + card backs + AI gist, Pay Guess, Work Vibe, Wrapped, Tracker, Orbit tabs + personal profile, match quiz, profile layout + Settings, Your market, Radar card + Where picker, school touches, Interview studio + AI voices, iPad pass, /internships SEO pages, guides + robots.txt |
| `docs/notes/jobs-bots-and-sources.md` | bot table + schedules, /bots This week / Audience / Insights, Board Scout, backlog, Adzuna/Jooble, more employers, Careers Finder, proof rules, payroll boards, Pay Finder, Hiring Pulse, freshness, Workday 429 / stale jobs / cool-off / alt boards, summary cache |
| `docs/notes/jobs-readers.md` | any reader in `lib/fetchers/`, systems we don't read and why, Amazon, Northrop + big names switched by hand, USAJOBS |
| `docs/notes/jobs-kinds-and-places.md` | `field`/`kind` rules (intern, fulltime, hourly, shadow, student roles, entry-level), all majors, remote/stateless US jobs, distance search + geocoder, location labels |
| `docs/notes/business-accounts.md` | /companies + verification (companies, recruiters, faculty), badges, accounts switching, packages + tiers + fulfillment, clean lists, Handshake answer, business on phones, Compare schools + galaxy, business redesign / look v2 / company colors, employer tour, owner account + lockouts, job posts, Talent, Messages, invite a company |
| `docs/notes/business-fairs-and-leads.md` | booth QR, Fair leads + ATS (Greenhouse/Lever/Ashby), claim page, openings email, RSVPs, teams + stages, results, door check-in, scan page (resume, ink, Pencil, paper resume), bell, scorecard, fair-day guide, remembered school, Fair Pass, HITT asks (office rank, relevant experience, interview scheduling), multi-sort + Excel + highlights + assign times, scans reaching the student |
| `docs/notes/schools-advisors.md` | school coverage, school research robot, Add your school, Advisor hub, posts/targeting/RSVPs, Office sheets, resume structure checks (door check-in + advisor Monday email are under "Dec 2 night" in business-fairs-and-leads.md) |
| `docs/notes/mobile-app.md` | the phone app in `mobile/` (Expo), push notifications (`lib/push.js`, `push_tokens`), app sign-in, EAS |
| `docs/BOTS.md` · `docs/SEO.md` · `docs/HANDOFF.md` | bot troubleshooting · search/AI visibility · open to-dos |
