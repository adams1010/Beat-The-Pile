# Handoff: cloud chat → VS Code (Nov 29 2026)

Claude: read this with CLAUDE.md at the start of a session. CLAUDE.md has the rules + a map, docs/notes/ has how each feature works; this file has what's open
and how the owners like to work. This repo is PUBLIC: never put keys, emails or private numbers in here.

## Open to-dos (newest first)
| When | What | Who |
|---|---|---|
| Dec 1 (urgent) | Upgrade Supabase to Pro. Database was in a grace period (egress 225% of free). Must be done before Dec 16 | Adam pays |
| Dec 2 | Follow up with NLx about feed access. This is the real fix for Workday (its main clusters block GitHub + Vercel; we never route around it) | Adam |
| Soon | Anthropic Console: confirm the new API key shows usage in your own org, then delete the old key in the other org | Adam |
| Soon | Set `MAIL_ADDRESS` in Vercel env (postal address for email footers, CAN-SPAM) | Adam |
| Soon | Let preview links sign in: `lib/auth.js` only trusts the old `intern-iq-…` preview names (previews are now `beat-the-pile-…-beatthepile.vercel.app`), and Clerk may block preview domains too. Owner decides (it's sign-in security) | Claude + Adam |
| Before Feb 4 | Get booth numbers for VT's spring fairs early (owners: from companies / the career center / secexpo@vt.edu) and add them to `fair/fairs.json` (`booth` per company, plus `map`/`boothNote` per fair). The route map (built Nov 30) draws itself once they're in | Adam + Maddox, Claude adds the data |
| Dec 5 | Activation check: how many sign-ups actually used Jobs / Tracker | Claude |
| Later | Decide what to do with Pay Guess (`/play/`, off every menu since Nov 29) | Adam + Maddox |
| Later | Refresh docs/BOTS.md to match docs/notes/jobs-bots-and-sources.md (it still says Vercel Hobby and the old 15-min finder schedule) | Claude |
| Later | Growth list on the HQ board: cross-post to TikTok/Shorts, video series, pay-data post, fair posts, career-center emails (Claude drafts, Adam sends), SEO pages, share images | both |

Running on its own: a monthly "Workday monthly check" scheduled task (1st of the month, 8:38 am ET) sends one request
per paused Workday cluster and reports. Bots run on GitHub Actions + Vercel as listed in docs/notes/jobs-bots-and-sources.md.

## Where things live
- **HQ board** (tasks for Adam / Maddox / Business): claude.ai/artifact/XXm6c1oDEqbn2yeHQGQux1. Whenever goals or next
  steps come up, add them there (lanes now/next/later/done). From VS Code Claude can't write to it; list them in chat instead.
- **Live site** beatthepile.com · **Vercel** project beat-the-pile (team beatthepile) · **Supabase** ancyjceciqendgahfqsd ·
  **PostHog** project 713300 (page views; counts only people who accepted analytics cookies).
- **Repo** github.com/adams1010/Beat-The-Pile (moved from beat-the-pile; both URLs work).

## How the owners like to work
- Adam: short bullets, honest pushback, visuals over walls of text, small targeted changes. Ask before rebuilding anything big.
- Show mockups or a test copy BEFORE anything big goes live: push a branch → Vercel makes a preview link → owners click
  through → "ship it" → merge to main (main deploys).
- **Nov 29 (Adam, VS Code):** don't hand him preview links to open. Show the change as a picture beside the chat (a
  Design artifact canvas, one artboard per option, the site's real look, real numbers or labeled "Example"), and give
  several ideas to pick from. Previews on branches are still fine for testing. Note: previews can't sign in yet.
- Ask first before: sending messages as the owners, spending money, entering passwords, deleting data.
- Never print or paste secrets. Keys live in Vercel env (and `CRON_SECRET`, `USAJOBS_*` in GitHub secrets).
- Commit as `adams1010 <286508602+adams1010@users.noreply.github.com>` so commits count on his GitHub graph.

## Recent decisions (Nov 28–29) not to undo
- /jobs: List is the default (Swipe is a switch); cards flip to a short summary (2–3 sentences, labeled "Summary");
  companies with 2+ roles group into one card by default, roles open inline; regions in the state picker;
  no posted pay → "Not posted" + a labeled estimate; intern yearly pay shown per hour.
- Tools menu = 8 (see "Tools trim" in docs/notes/student-features.md).
- Workday clusters paused with no end date; stale jobs hide after 7 days unseen.

## Setting up on a new laptop
- Windows: the tests are bash (`bash tests/run.sh`); run them from Git Bash, or ask Claude to run them.
- Connectors (Supabase, Vercel, PostHog, GitHub `gh`) are per machine: add them in Claude Code, each with its own login.
