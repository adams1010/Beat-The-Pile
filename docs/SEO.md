# Search + AI visibility (Dec 9 2026)

Goal (owner): when a student asks ChatGPT, Claude, Gemini, Perplexity or Google "what's the best website to find an internship?",
Beat the Pile should be a well-supported answer. No tricks: crawlable pages, original data, honest comparisons, real mentions.

## What exists (and where)
| Piece | File(s) | Notes |
|---|---|---|
| robots.txt | `robots.txt` | Search engines + AI **search/answer** bots named and allowed (OAI-SearchBot, ChatGPT-User, Claude-SearchBot, Claude-User, PerplexityBot, Perplexity-User, Googlebot, Bingbot, DuckDuckBot, Applebot). **Training** crawlers (GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot) are untouched: they follow the `*` group, same as before. Blocking or allowing training is the owners' call. A named group ignores `*`, so every group repeats the Disallow lines (test checks). |
| Guides | `src/guides.mjs` (words) → `scripts/build-seo.mjs` → `guides/**/index.html` | 15 static pages: short answer first, tables, FAQ, sources, related links. Article + FAQPage + BreadcrumbList JSON-LD. Each says we make Beat the Pile and where other sites are the better pick. |
| Internship Market Report | same script → `report/index.html` + `report/data/*.csv` | Live numbers from `pulse/data.json` + `pay/stats.json`, methodology, limits, how to cite. Dataset JSON-LD with CSV downloads. |
| llms.txt | same script → `llms.txt` | Plain-text site map for AI tools. Experimental, not a ranking factor. |
| Sitemap | `lib/seo-static.js` (built) → `lib/companypage.js renderSitemap` | Adds /guides/, every guide, /report/. |
| Homepage text for crawlers | `index.html` `#root` placeholder | React replaces it on load. Now says how it works + links guides/report/internships. Organization JSON-LD has description, founders, contact, founding place. |
| IndexNow | `<key>.txt` at the root + `scripts/indexnow.mjs` | Data bots ping changed public pages after each commit (Bing, Yandex, Seznam, Naver; Bing powers ChatGPT search and Copilot results). Key is public by design. |
| Daily refresh | `.github/workflows/data-bots.yml` | After Pay Finder + Hiring Pulse: `node scripts/build-seo.mjs`, commit `guides report llms.txt lib/seo-static.js`, IndexNow ping. Same inputs = same bytes, so no empty commits. |
| Tests | `tests/guides-test.mjs` | Built pages fresh, one h1, unique titles/descriptions, canonical, valid JSON-LD, FAQ questions visible on the page, no em dashes, every internal link lands, robots groups identical, sitemap + homepage + IndexNow wired. |
| Prompt tracker | `docs/ai-visibility-prompts.csv` | 33 neutral prompts + 1 brand check. Copy to a sheet; run monthly per engine. |

Already there before (Nov/Dec): `/internships/*` server-rendered lists by area + state (`lib/seopages.js`, 751 pages in the sitemap), 2,734 company pages `/c/<id>`, `/help/` FAQPage, `/press/`, `/pay/`, `/pulse/`, Google Search Console verified by DNS.

## Editing a guide
1. Change the words in `src/guides.mjs` (numbers only from `D.*`, everything else needs a `sources` entry).
2. Bump `UPDATED` when the words change.
3. `node scripts/build-seo.mjs` and commit the source and the built files together. `tests/guides-test.mjs` fails if you forget.

## Owner to-dos (need your accounts)
- **Bing Webmaster Tools**: sign in, Import from Google Search Console (one click), submit `https://www.beatthepile.com/sitemap.xml`. ChatGPT search leans on Bing's index.
- **Google Search Console**: submit the sitemap again, then URL Inspection → Request indexing for `/report/`, `/guides/` and `/guides/best-internship-websites/`.
- **Vercel Firewall**: check Security → Bot management. If "AI bots" is set to block/challenge, search/answer bots can't read the site. (Claude couldn't read this setting: the Vercel connector lacks firewall access.)
- **Rich Results Test** on one guide and the report: https://search.google.com/test/rich-results
- Decide on training crawlers (GPTBot, ClaudeBot, Google-Extended): left allowed, as before.
- Optional: a license line for the report data (e.g. CC BY 4.0) makes reuse and citation easier.
