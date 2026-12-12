# Platform, data, security and how we work

Covers: stack limits, privacy/AI/data-integrity rules, legal + consent, launch audit, data model, security lockdown, sign-up emails to owners, the owner control center, two-people git rules, working-on-it notes.

_Moved word for word from CLAUDE.md on Dec 11 2026 (sections kept in their original order, nothing reworded). The rules that apply everywhere are repeated in CLAUDE.md; this file has the feature details and dated history. Add new notes for this area here, newest at the bottom, and lift any new always-on rule into CLAUDE.md._

## Original top of CLAUDE.md (positioning, admins, non-negotiables)
# Beat the Pile (formerly InternIQ) — read this first

**Beat the Pile** (www.beatthepile.com — the bare domain redirects there; still also served at intern-iq-psi.vercel.app) helps **every student, any major,
land an internship — and their first full-time job**: real internships **pulled straight from each company's own job board**, plus Career Fair Mode, My Season, and the Opening Radar.
Owner: Adam Shiloni (VT mechanical engineering). **Positioning (Nov 2026): for every major — never write copy that implies it's only for engineers. Internships first, early-career full-time too (Nov 8) — lead with internships, never drop them.** The Vercel project and database keep the old "InternIQ" names (the GitHub repo is now adams1010/beat-the-pile) — only
the brand changed. All student-facing copy says "Beat the Pile".
Admins (can flip bot switches, paste links): `ADMIN_EMAILS` env in Vercel (the two owners). Unset = `lib/admins.js` matches the owners by SHA-256 hash; never write the addresses in the repo.

**Non-negotiables**
- Never show a listing from a board the robot hasn't *proven* belongs to that company (see Proof rules below).
- Never fabricate stats, testimonials or reviews. Every number on the site/demo is live data or cited. Example screens
  in the demo are labeled "Example". No AI-generated company lists anywhere (the homepage quiz shows real listings only).
- Estimates are labeled as estimates (match %, resume scores, Radar opening dates, "Posted ~" dates).
- Ask the owner before anything that sends messages as him, spends money, enters passwords, or deletes data.
- Never print secrets (CRON_SECRET, Supabase keys, Anthropic key). Never paste them into chat.

## Stack & hard limits
| Piece | Notes |
|---|---|
| Vercel (Hobby) | Static pages + `api/*.js` functions. **Max 12 function files — we're AT 12.** Add features as actions inside existing files (`api/me.js`, `api/discovery.js`), never new files. |
| Supabase (Postgres, project `ancyjceciqendgahfqsd`) | REST via `lib/db.js`. **PostgREST returns ≤1000 rows per request — use `db.selectAll*` for anything that can grow.** |
| Clerk | Sign-in. `lib/auth.js` verifies JWTs. |
| GitHub Actions (repo is **public** → unlimited minutes; making it private would cap at 2,000 min/mo) | Runs the heavy bots + `probe.yml` for testing against real sites. |
| Anthropic API (Haiku 4.5, $1/$5 per M tokens) | Briefs, AI follow-up emails, homepage AI. Every call costed in `ai_usage`; monthly cap on /bots (default $10). |

The Claude workspace **can't reach company websites**. To test against real sites, dispatch `probe.yml`
(`gh api -X POST repos/adams1010/beat-the-pile/actions/workflows/probe.yml/dispatches -f ref=<branch> -f "inputs[code]=<async JS>"`),
then read `PROBE_RESULT` from the run logs. In the JS, `await import(process.cwd() + "/lib/….js")` works. Use real
tab/newline escapes (`"\t"`, `"\n"`) — the code is passed through bash single quotes.

## Privacy, AI and data-integrity rules (from the Nov 2026 audit — keep them)
- **Resume QR**: new uploads start **private** (`resume_share=false`); students turn it on. `rotate` = new token (old QR
  dies), `resume_delete` = file + link gone. QR redirects hand out **2-minute** signed links.
- **AI**: every call goes through `callClaude()` in `lib/aiusage.js` — atomic budget reservation (Postgres
  `ai_reserve`, one lock), real cost settled after, **fails closed** if the budget table can't be read.
  `/api/generate` takes `{feature, input}` only — prompts are server-side templates (no free-form prompts).
  Rate limits are durable + shared: Postgres `rate_take(key, window_s, max)` via `rateOk()`. Fails closed.
- **Community wall** (`/api/community`, tables `community_posts/_replies` in the main DB): everything starts
  `pending`; AI approves/hides; AI down/over budget/unclear → stays pending for owner review (`admin_list`,
  `admin_review` with Clerk admin sign-in). 3 reports → back to pending. Only public fields are returned.
- **Concurrent saves**: every write to `user_jobs` goes through `mutate()` in `lib/userdata.js` (version column,
  retry on conflict). `user_home` (homepage sync) is versioned the same way in `api/usersync.js`, which also
  **merges** devices on sign-in and mirrors homepage tracker entries into My Season (`apps` ids `h:…`).
- **Dates**: `posted_on` (employer text) ≠ `first_seen` (our robot). `lib/dates.js postedInfo()` → exact, estimated
  ("Posted 3 Days Ago"), or null ("30+ days", junk). Apply-speed stats only use employer dates.
- **Auth**: `lib/auth.js` checks signature, expiry, **issuer** (from the publishable key) and **azp** (our domains,
  this project's previews, localhost; add others with `ALLOWED_ORIGINS`). Rejections are logged as `[auth] rejected`.
- **Errors**: APIs never return raw database errors; a failed load is 503/500 with a plain message, never an empty
  list that looks like "no jobs". Pages show "couldn't load" differently from "nothing found".

## Legal, consent & accessibility (Nov 12 2026)
Pages: `/privacy/` (plain words + who we are, purposes/legal bases, 16+, retention, rights incl. US states/EU/UK + GPC, security, transfers, changes) · `/terms/` (16+, listings not guaranteed, not an employment agency, AI drafts, user content, prohibited use, employer rules §7, founding-member benefit scope §8, logos/copyright takedown, as-is, liability cap, Virginia law) · `/cookies/` · `/refunds/` (nothing is charged) · `/accessibility/` (WCAG 2.1 AA goal, no audit claimed). Owner answers: **CuzzoCore LLC** (Adam + Maddox are the members; also runs their personal-training business) — pages say "a service of CuzzoCore LLC" (switch to "d/b/a Beat the Pile" once the assumed name is filed), contact = **support@beatthepile.com** (Nov 17: ImprovMX forwarding → owner Gmail; MX mx1/mx2.improvmx.com + SPF TXT on the root, added in Vercel DNS) + the Feedback button; the footer has a Support link, minimum age 16, Virginia law. **`/consent.js`** (loaded by nav.js): legal footer on every page + cookie choice — saved `btp_consent` (`all`|`necessary`) wins → GPC/DNT = off → Europe time zones = banner, analytics off until Accept → elsewhere on, "Cookie settings" in the footer. `/ph.js` boots PostHog only when `btpConsent.analytics()`, and masks all text/attributes. PostHog project 713300 has "Anonymize IPs" on (owner, Nov 29): IP addresses are dropped from every event. /start/ and /business/setup/ show "By continuing, you agree to…". Global `:focus-visible` outline + skip link fallback in nav.js; `--faint` text color is `#5E6A80` (4.8:1 on #EEF1F6); never use #94A3B8/#8590A6 text on light backgrounds. Tests: `tests/consent-test.mjs`.
**Audit Nov 21 (owner "ducks in a row"):** Geist is self-hosted (`/fonts/geist.css` + `Geist-Variable.woff2`, OFL, from npm geist 1.9.2; Google Fonts sent every visitor's IP to Google before consent) and jsPDF/pdf.js on the homepage come from `/vendor/` (no cdnjs): never add a third-party font/CDN link. Profile Settings has an **Emails** card (`emailCard()` in u/index.html: weekly job alerts + follow-up reminders switches → actions `alerts`/`remind`; `alerts {on}` with no major keeps the one on file, else `defaultAlertMajor(profile.major)`). Email footers: why you get it, Unsubscribe + Email settings (`/u/#settings`), "Beat the Pile, a service of CuzzoCore LLC" + `MAIL_ADDRESS` env (CAN-SPAM postal address, owner to set in Vercel), contrast-safe greys. Privacy page now says alerts are on when the sign-up box stays ticked. Already fine: List-Unsubscribe + One-Click headers, POST-only unsubscribe, PostHog only after consent (opt-out on withdrawal), GPC/DNT honored.
**LinkedIn/Indeed comparison (Nov 21):** both put every policy on the sign-up line and link community rules + job-safety help in the footer. Added `/safety/` (Safe job search: what we never do, what we check, red flags, FTC/IC3/identitytheft.gov) and `/community-guidelines/` (be real · respectful · safe · useful, what happens after a report; part of the Terms §6), both in the footer (consent.js) and on the sign-up lines (/start/ names Terms, Privacy, Cookie Policy, Community guidelines; /business/setup/ names the guidelines). Not copied on purpose: a "Your privacy choices"/Do-Not-Sell link (we don't sell or share data for ads, privacy page says so). Still the owner's call: a DMCA designated agent at copyright.gov ($6) if user uploads grow, and a help center.

## Owner control center (Dec 2 2026, owner: "a separate kind of website where Maddox and I can see absolutely everything… we're presenting a lot")
`/owners/` (noindex, not in the sitemap; owners only via `POST /api/me {action:"owner_check"}`, which also sets localStorage `btp_owner` so the account menu shows "Owner control center"; /business/admin/ sets it too). Sidebar tabs: Start here (live tiles: internships/entry/hourly/companies/founding spots/fairs/schools/VT picks + last 8 commits from the public GitHub API) · Present (employer, advisor and student demo flows, each link in a new tab) · Student site · Business site · Admin & numbers · Schools & advisors · Robots · How it goes live (push → Vercel → layout check, where things live, latest Actions runs) · Dashboards (GitHub, Vercel, Supabase, Clerk, Stripe, PostHog, Resend, HQ, map). **Every page folder must be listed in `PAGES` in owners/index.html** (`tests/control-center-test.mjs` fails otherwise). /business/admin/ has a jump row and section ids (`#emp #fbAdmin #saAdmin #staffAdmin #heardAdmin #interestAdmin #myAccts`; hash links scroll once the sections load). Tools menu = 9 (+ Advisor picks, owner: "hard to find"). Employer tour: 14 chapters (+ "Already on Handshake?" for both orders, + "Advisor picks" in the school order), quick links to the real pages under the header, "Comes with every verified company page" from packages.json `included`, a chapter menu in the present bar (phones: Back · menu · Next/Exit).

## Launch audit (Nov 17 2026)
- **/api/listings keyset paging:** `?after=<first_seen>~<id>` (= `meta.next` of the previous page; not with offset). /jobs pages with it. Deep OFFSETs (60k = 1.6 s) caused most of the 348 statement timeouts (Nov 12–17); a cursor page is ~5 ms. Index `listings_open_field_kind_first_seen`; `listings_open_groups` (index-only) took the summary rpc from ~3 s to ~0.1 s. Tests `tests/paging-test.mjs`.
- **Orbit Block + Report** (app-store rule for messaging): `orbit_block|orbit_unblock|orbit_report` (lib/orbitnet.js, table `orbit_blocks`). Either side blocking = no requests, messages, search or Orbit lists between them. Reports → `feedback` kind `orbit_report` (reason + last 8 messages + both Clerk ids) and block. Chat dialog has Block / Report / Unblock.
- **Delete account** (app-store rule): `/u/#delete-account` → `action:"delete_account", confirm:"DELETE"` = Delete all my data + employers row + blocks + the Clerk user. Privacy page says so.
- Unsubscribe links: GET shows a button, only POST unsubscribes (email scanners open links). Cron secret compared in constant time. `/start/?next=` refuses `//host`. `/api/jobs` (Adzuna) same-site + 40/10 min per IP. Public feedback 10/10 min per IP. Job links must be http(s) (fetchers/index.js). Auth previews only `intern-iq-*-adams10-7615s-projects.vercel.app`.
- React + pdf.js are self-hosted in `/vendor/` (no unpkg/cdnjs). nav.js adds manifest/app tags to every page; `icons/maskable-512.png`; branded `404.html`.
- **Owner: Reports & feedback** on `/business/admin/` (`admin_feedback`, `admin_feedback_done {id, undo}`, `admin_suspend {id, confirm:"SUSPEND"}`): every Report-a-problem note + Orbit report, open first; `feedback.handled_at` marks handled. Suspend (Orbit reports only) reads the reported id from the stored report, bans that sign-in at Clerk (undo: Clerk → Users → Unban), hides their profile, removes their connections, un-verifies any business row.
- **AI pools:** nav.js attaches the Clerk token to `/api/generate` calls; signed-in = `gen-user:<uid>` + `gen-site-member` (400/h), anonymous = `gen-ip` + `gen-site` (200/h). A bot can only fill the anonymous pool.
- `icons/icon-1024.png` = opaque App Store icon (upscaled from the 512; swap in the original artwork if there is one).
- **Native app later:** a Capacitor/TWA wrapper signs in from its own origin (e.g. `capacitor://localhost`); `capacitor://localhost` and `https://localhost` are already accepted by lib/auth.js (Nov 17); they still must be allowed in Clerk's dashboard.

## Data model (Supabase)
`company_candidates` (robot queue + results: status, ats, config, hint, priority, detail) · `listings` (match, field,
first_seen, closed_at, link_ok, link_fails) · `feed_runs` + view `feed_last` · `user_jobs` (saved, applied, apps,
starred, seen_at, fair_notes, resume_*, weekly_goal, **version**) · `user_home` (homepage profile/tracker/resumes,
version) · `community_posts` / `community_replies` (status pending/approved/hidden) · `company_briefs` · `feedback` ·
`bot_settings` (switches; row `ai` holds `cap_usd`) · `bot_runs` · `ai_usage` (reserved flag) · `rate_hits`.
Functions: `rate_take`, `ai_reserve` (service role only). Storage bucket `resumes` (private, signed links).
`/api/listings` extras: `?summary=1` (counts only), `?ids=` (your history incl. closed), `?limit=&offset=` (paging).
`/api/discovery?bots=1` is public **switches only**; full control-room data needs an owner token or CRON_SECRET.

## Two people, one repo (Nov 30 2026, after Maddox's local copy undid a day of work)
Adam and Maddox (each with their own Claude) both push to `main`. GitHub `main` is the only source of truth; a laptop copy can be hours behind. Every Claude, every time:
- **Before editing:** `git fetch origin && git status`. If `main` is behind, `git pull --rebase origin main` FIRST. Never edit an old copy.
- **Before pushing:** `git pull --rebase origin main`, run `bash tests/run.sh`, then `git push`. If the push is rejected, pull again; **never `git push --force`** and never `git reset --hard` / `git checkout -- .` over someone else's commits.
- **Conflicts:** keep BOTH sides. Never resolve by taking only your version of a file; if unsure, stop and ask the owner.
- **Never "restore" a file from your own older copy** to fix something. Fix forward on top of the latest `main`.
- Small commits, pushed soon (a long-lived local change is what goes stale). Big or overlapping work: a branch + pull request.
- Say what you're touching in the HQ task before you start (e.g. "Maddox's Claude: /fair page") so the other side stays off it.
- Commit with your own git name/email.

## Working on it
- **Start here (Nov 29):** read `docs/HANDOFF.md` too: open to-dos, where things live, how the owners like to work (moved from the cloud chat to VS Code).
- Clone on Adam's laptop: `C:\Users\adams10\Downloads\GIthub\Beat-The-Pile` (Windows, VS Code + Claude Code). Tests are bash: run from Git Bash.
- **Windows line endings (Nov 29):** `.gitattributes` keeps every text file LF on all machines (`* text=auto eol=lf`, images/fonts marked binary). Git for Windows defaults to CRLF checkouts, which broke 4 tests (`\n` regexes) and would stamp home.js with the wrong hash. In code, build file paths with `fileURLToPath(import.meta.url)`, never `new URL(…).pathname` (gives `/C:/…` on Windows; fixed in lib/companypage.js, lib/employer.js, lib/staffcheck.js + 2 tests). All 110 tests pass on Windows.
- Clone: `/home/claude/beat-the-pile` (repo adams1010/beat-the-pile; renamed from InternIQ). Push to `main` deploys (check
  `gh api repos/adams1010/beat-the-pile/commits/<sha>/status`).
- **Commit author (owner, Nov 25):** commit as `adams1010 <286508602+adams1010@users.noreply.github.com>` (`git config user.name/user.email` in a fresh clone) so commits count on his GitHub graph; keep the Claude co-author trailer.
- Tests: `bash tests/run.sh` (offline, everything faked via `tests/fakedb.mjs`). Add a test for every bot/reader/API change.
- Risky robot changes: push a branch, run `probe.yml` with `ref=<branch>` against real sites, then merge.
- Secrets in GitHub: `CRON_SECRET` only. Everything else lives in Vercel env.
- Owner prefs: short bullets, honest pushback, visuals, small targeted changes, test before deploying.

## Security lockdown (Dec 10 2026, Adam: "everything has to be locked down")
- **The repo is PUBLIC.** Never commit a key, token, `.env`, real student data or an email address. gitleaks over all 1,009 commits (Dec 10) found only test fixtures, the public IndexNow key and false positives. GitHub secret scanning + push protection are on. `SECURITY.md` = how to report a problem.
- **Company teams = verified + same confirmed email domain** (`teamOf` in lib/leads.js). Proving a DIFFERENT work-email domain sends a verified account back to `pending` (`biz_email_confirm`), so nobody can hop into another company's leads, scorecards or ATS.
- **Profile QR = a public handle, not a secret:** a profile scan gets the profile's shown contact email, else the sign-in email ONLY for students with "Let employers find me" on and contact not hidden (`cardOf(row, email, {via})`). Resume QR (secret token) keeps the sign-in email.
- **Lead writes never overwrite each other:** anything that changes `fair_leads.marks` (ink, scorecard answers, interview invites/bookings) goes through `patchLead()` in lib/leads.js = re-read + write only if `updated_at` is unchanged, retry up to 6x, keep every other part of marks. `scorecard_save` does the same on `employers.updated_at`. (Ink is still whole-page per device: two people drawing on the SAME page at the same second = the later page wins.)
- **Owner audit log:** every `admin_*`, `biz_admin_*`, `staff_admin*` action writes a row to `admin_log` (supabase/admin_log.sql; actor Clerk id, action, target id/key/slug, IP; never bodies or emails) BEFORE it runs, so non-owner attempts are recorded too (`lib/adminlog.js`). Until the SQL runs it logs `[admin]` lines to the Vercel log only.
- Every GitHub workflow declares `permissions:`; read-only unless it commits. Third-party actions are pinned by commit SHA. pdf.js always runs with `isEvalSupported: false` (CVE-2024-4367).
- Database (checked Dec 10): RLS on every table; only `listings`, `company_candidates`, `feed_runs` are publicly readable; `resumes` bucket private; anon can only run `listing_groups`.

## New sign-up emails to the owners (Dec 10 2026, Adam: "notified every single time a new person joins")
**"How did you hear about us" (same day, Adam):** students get "At an event or presentation"; the business "event" answer now reads "At an event or presentation (conference, talk, meetup)" (same key, old answers keep counting). The email shows the readable answer, not the key.
`lib/signupnotify.js`: one email to each owner (`ownerEmails()` in lib/admins.js) for every first sign-up: students + school staff when `onboard` saves their first profile, company pages + recruiters on their first `biz_save` with a company name. Says who, role (Student / Professor / Career specialist / Recruiter / title), school or company, major + grad, email, how they heard, who invited them, running total. Owners' own sign-ups skipped; only with RESEND_API_KEY; never fails or holds a sign-up (≤4 s). Not caught: someone who makes a Clerk login but never finishes step 3. **Push later:** `PUSH_SENDERS` gets `{title, body, url}` once the app exists. Tests `tests/signupnotify-test.mjs`.

## Security directive (Dec 12 2026)
- Tracker: `docs/security/risk-register.md` (risk register, phases, what's solid). Update a row when it changes.
- **Every owner check goes through `ownerOf(clerkUser)` in `lib/admins.js`** (verified owner email; with `OWNER_MFA=on` in Vercel also Clerk `two_factor_enabled`). `owner_check` returns `mfa` + `mfaRequired` for owners only. Turn `OWNER_MFA=on` only after both owners have 2FA in Clerk, or owner tools lock.
- Public profiles: 300 lookups / 10 min per network (visitors) or per account (signed in); contact details at most 200 views/day per account (`PROFILE_PER_10MIN`, `PROFILE_CONTACT_PER_DAY` in api/me.js). Tests: `tests/security-dec12-test.mjs`.
- `/.well-known/security.txt` already existed (Expires 2027-11-14: renew before then). `.github/dependabot.yml`: one grouped PR per ecosystem, semver-major skipped (security updates still come); `/mobile` security-only (Expo upgrades by hand with `npx expo install`). Vercel skips previews for `dependabot/**` (vercel.json `git.deploymentEnabled`). Babel 8 (core + preset-react together) is a manual upgrade.
- **Agreement records (lib/legal.js):** Clerk `private_metadata.legal.user` (after sign-in on /start/, action `legal_accept` method `signup_notice`, includes `age16`) and `.legal.employer` (on `biz_email_confirm`), each `{terms, privacy, at, method}`, older versions kept in `legal.history`. `LEGAL` versions must equal the "Last updated" dates on /terms/ and /privacy/ (`tests/legal-test.mjs`): when you edit either page, bump the date AND `LEGAL`.
- `admin_log` table created in production Dec 12 (Adam OK'd), RLS on, service role only.

- **CSP report-only (lib/csp.js):** vercel.json `Content-Security-Policy-Report-Only` must equal `cspPolicy()` (tests/csp-test.mjs; regenerate the header from it). Reports → `POST /api/config?csp=1` → one `[csp]` log line (no DB, no query strings). Adding a third-party script/iframe/API host = add it to `lib/csp.js` too. Read reports in Vercel runtime logs (search `[csp]`) before moving the policy to the enforced header.
