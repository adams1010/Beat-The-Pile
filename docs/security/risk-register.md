# Risk register + implementation tracker (started Dec 12 2026)

The permanent tracker for Adam's security / privacy / legal directive. Builds on the Dec 10 lockdown (PR 33, `SECURITY.md`).
Update a row when its status changes. Severity = likelihood x impact, today, for a career-fair platform with students,
employers and career specialists. "Eng" = code we can ship; "Owner" = Adam/Maddox settings; "Legal" = needs a lawyer/insurer.
Nothing here claims the site can't be hacked or sued; it lists what reduces the risk.

## What is already solid (inspected Dec 12, live DB checked read-only)
- Sign-in: Clerk token signature, expiry, issuer and azp checked server-side (`lib/auth.js`). No passwords stored by us.
- Database: RLS ON for all 24 public tables (re-checked Dec 12; plus 1 view, `feed_last`, which runs as the caller so it can't bypass RLS); only `listings`, `company_candidates`, `feed_runs` are publicly readable
  (job data). Everything else = server only (service key never reaches a browser). Supabase security advisor: 0 warnings.
- Resumes: private bucket, PDF only, 3 MB cap, handed out only as 2-minute signed links; QR starts private.
- Employer isolation: Find talent / messages / scanning / leads only for `verified` employers; teams = verified + same
  confirmed email domain; `patchLead()` + scorecard version checks; ATS keys sealed.
- Abuse: shared Postgres rate limits + AI budget, both fail closed. Block/report, suspend, delete account, download my data.
- Privacy: PostHog/Careerjet only after consent, GPC/DNT honored, fonts + libraries self-hosted, unsubscribe is POST.
- Payments (PR 36, merged Dec 12): Stripe Checkout made on the server, no card data touches us, live key refused unless `STRIPE_LIVE=on`.
  NOT live yet: `fair_orders` table does not exist in production (checked Dec 12), so payments stay off until it is created.
- Secrets: none in git history (gitleaks Dec 10), push protection on, workflows read-only tokens, actions pinned by SHA.

## Register
| ID | Risk | Sev | Type | Mitigation | Status |
|---|---|---|---|---|---|
| R1 | Owner audit log table `admin_log` does not exist in production, so owner actions only reach short-lived Vercel logs | High | Owner | Run `supabase/admin_log.sql` (additive, creates one table) | Done Dec 12 (table created with Adam's yes, RLS on, checked live) |
| R2 | Owner tools trust a verified email only; a stolen owner session or inbox = every owner power (suspend, approve companies, audience) | High | Eng+Owner | `ownerOf()` + `OWNER_MFA=on` requires Clerk two-step sign-in for every owner check | Built (PR, Dec 12); Adam turns on 2FA, then `OWNER_MFA=on` |
| R3 | No `script-src` Content-Security-Policy: one XSS bug could read the sign-in token | High | Eng | Phase 1 built: Report-Only CSP (`lib/csp.js`, reports to `/api/config?csp=1` → `[csp]` Vercel log lines, origins+paths only). Local check: 22 pages, 0 violations (signed-in Clerk + Careerjet flows not testable offline). Phase 2: enforce after a clean week. Phase 3: hash inline scripts, drop 'unsafe-inline' | Report-only, PR pending |
| R4 | Public profiles (`/api/me?u=`) had no rate limit; handles are names, so a script could walk them; any free account saw contact details unlimited | Med | Eng | 300 lookups / 10 min per network or account; contact details 200 / day per account | Built (PR, Dec 12) |
| R5 | Terms/Privacy acceptance is "by continuing" text only: no stored version, time or 16+ confirmation; employers never click an employer agreement before paying | Med | Eng+Legal | `lib/legal.js`: Terms/Privacy version + time (+16+) in Clerk private metadata after sign-in on /start/ and when a business proves its work email; history kept; versions tied to page dates by test. Still to do: clickwrap checkbox (Clerk "require legal consent" setting) and a re-accept prompt when Terms change | Built, PR pending |
| R6 | Legal pages written in-house, never lawyer-reviewed; no Employer Agreement, DPA, subprocessor list, retention schedule | Med | Legal | Lawyer review of Terms/Privacy, Employer Agreement + DPA for schools/companies | Founder to-do |
| R7 | Backups unverified: no restore ever tested; Supabase backups do NOT include the resumes Storage bucket | Med | Owner+Eng | Confirm plan backups, do one restore drill to a branch, weekly resume-bucket copy | Founder to-do + planned |
| R8 | `main` unprotected (force-push/delete), Dependabot alerts off, no dependency update PRs | Med | Owner+Eng | Branch rule (block force-push + delete), Dependabot alerts; `.github/dependabot.yml` added | Partly built |
| R9 | Self-hosted libraries (pdf.js, React, jsPDF, jsQR) are invisible to scanners | Low | Eng | Inventory in `docs/security/sbom.md`, check monthly | Planned |
| R10 | Account role ("student/employer") lives in Clerk `unsafe_metadata` (the browser can change it); used only for soft limits, real gates use DB `verified` status | Low | Eng | Move role to server-set `public_metadata` | Planned |
| R11 | Owner email hashes sit in the public repo and can be guessed by dictionary | Low | Owner | Set `ADMIN_EMAILS` in Vercel, then remove the hashes | Founder to-do |
| R12 | No written incident response plan (security.txt already exists, expires 2027-11-14) | Low | Eng | `docs/security/incident-response.md` | Planned |
| R13 | Repo is public: matching rules, proof rules and scoring are readable by competitors | Med | Owner | Decide: private repo (costs Actions minutes) vs public; keys are already server-only | Founder decision |
| R14 | Hiring-fairness: employer star ratings, lead filters and talent ranking could later become "automated employment decision" tools | Low now | Legal | Keep humans deciding; no protected traits stored; legal review before any AI ranking of candidates | Watch |
| R15 | AI: resumes and notes go to Anthropic/OpenAI through server templates; prompt injection from resume text | Low | Eng | Prompts are server templates, outputs are drafts only, no AI takes actions; document providers' retention | Doc to-do |
| R16 | Vendor accounts (GitHub, Vercel, Supabase, Clerk, Stripe, Resend, Expo, domain registrar) without enforced 2FA | High | Owner | 2FA everywhere, owners only, recovery codes stored offline | Founder to-do |

## Independent re-audit (Dec 12 2026, second pass)
Treated the first pass as possibly wrong and tried to break it. Method: read the code paths, ran attacks as offline tests
(`tests/security-reaudit-test.mjs`, fake DB, no production traffic), read-only schema checks on the live database (no rows read).

**Claims re-checked**
| First-pass claim | Verdict | Evidence |
|---|---|---|
| RLS on all 24 tables | True | live `pg_class`: 24/24 tables RLS on; no policies except 3 public job tables; storage has 0 policies + private bucket |
| Advisor 0 warnings | True, 21 INFO | all "RLS on, no policy" = server-only by design |
| Cross-company isolation | True in code, now tested | every lead action filters by team keys; 10 attack calls from another company refused, Acme's rows byte-identical |
| Resumes private | Partly false, fixed | bucket private + signed links, BUT any verified company could pull a resume by typing a student's public @handle (R17) |
| Every owner action logged | Partly false, fixed | only `api/me.js` logged; community moderation + robot/bot/AI-budget edits did not (R20) |
| Deletion complete | False | see R21 |
| Backups | Unverified | nothing tested; still R7 |
| PR 35 push / PR 36 payments ready | Not live | `push_tokens` and `fair_orders` tables are missing in production (`admin_log` was created Dec 12, RLS on) |

**New findings**
| ID | Risk | Sev | Status |
|---|---|---|---|
| R17 | Profile-QR "scan" = a public @handle, so any verified company could add any public student as a lead from home and get their resume link whenever resume sharing was on, even if the profile hid it (the Dec 10 fix covered the email only) | High | Fixed (this PR): resume only via a resume QR or a profile that shows it; old leads keep theirs |
| R18 | PostHog got full page addresses, incl. `/book/?t=` interview booking links (act as the student), `/start/?email=`, `/business/scan/?r=` | Med | Fixed (this PR): `before_send` strips ?query and #hash |
| R19 | A verified company could open unlimited unpaid invoices for one Spotlight fair: each holds a spot forever (sell-out for everyone else) and Stripe emails each to any address typed (20/hour) | Med | Fixed (this PR): one open order per package + fair |
| R20 | Owner tools in `api/community.js` + `api/discovery.js` skipped the owner audit log | Med | Fixed (this PR) |
| R21 | Deletion gaps: PostHog person (identified by account id) never deleted; career-specialist workspaces (`adv_books.owner/members`, `adv_rows.updated_by`) keep the id; leads already sent to a company's ATS or exported to CSV/Excel can't be recalled; Vercel request logs may keep query strings for their retention window | Med | Open: needs owner choices (PostHog personal API key; what happens to a shared workspace) + privacy-policy wording |
| R22 | Team = base email domain. Shared-tenant hosts (`x.onmicrosoft.com`) collapse to one domain, so two unrelated companies could become one team after owner approval | Med | Fixed (this PR): those addresses refused. Still relies on owner review for anything else |
| R23 | Lead "remove" for another company's lead id answered "removed" (nothing was deleted; misleading) | Low | Fixed (this PR): 404 |
| R24 | Several secrets fall back to `CLERK_SECRET_KEY` (ATS key sealing, interview links, email codes): rotating the Clerk key silently breaks saved ATS keys and open booking links | Low | Open: set `ATS_SECRET` + `INTERVIEW_SECRET` in Vercel before any rotation |
| R25 | Phone app deps: 17 moderate advisories (Clerk's optional Solana wallet packages, minimatch, uuid) | Low | Open: Dependabot now watches `/mobile`; app isn't in a store |
| R26 | jsPDF 2.5.1 (self-hosted) has public DoS advisories (fixed in 3.x/4.x); pdf.js 3.11 CVE-2024-4367 is blocked by `isEvalSupported:false` on all 4 call sites (checked) | Low | Open: upgrade jsPDF |
| R27 | Contact details default to "shown" to every signed-in member once a student types them (privacy-by-default asks for off) | Low | Open: product decision |
| R28 | Payments poll Stripe (no webhook): a paid order shows up at the next page check or the daily cron, worst case ~24 h | Low | Accepted for now |

**Can't verify from here (owner dashboards):** Clerk attack protection / MFA / recovery settings, Supabase backup plan + PITR,
Vercel deployment protection, GitHub branch rules, 2FA on vendor accounts, Stripe account settings.
**Needs a professional:** lawyer (Terms, Privacy, Employer Agreement, DPA, FERPA position with schools), external pen test
before school/enterprise contracts, cyber insurance, accountant for Stripe Tax setup.

## Phases
1. **This week (Eng):** R2, R4, Dependabot (PR 1) · R5 terms acceptance record (PR 2) · R3 CSP Report-Only (PR 3).
2. **Before school/employer contracts:** R6 legal review + Employer Agreement/DPA, R7 restore drill, R9 SBOM, R12 incident plan, R10 role move.
3. **Before scale/investors:** independent pen test, cyber + E&O insurance, SOC 2-style policies, entity + IP assignment clean-up.
