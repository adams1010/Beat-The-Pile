// scripts/indexnow.mjs (Dec 9 2026): tells IndexNow search engines (Bing, Yandex, Seznam, Naver; Bing feeds
// ChatGPT search and Copilot) which of our pages just changed, so they re-read them within hours instead of weeks.
// The key is public on purpose: IndexNow proves we own the site by fetching /<key>.txt from it.
// Usage: node scripts/indexnow.mjs <changed file paths…>   (repo paths like guides/x/index.html, report/index.html)
// Runs from data-bots.yml after a commit. Never fails the workflow.
const KEY = "1c1ce6c7a5e0e6d24ae4fb415cf0895a";
const SITE = "https://www.beatthepile.com";

export function urlsFor(files) {
  const urls = new Set();
  for (const f of files) {
    if (/(^|\/)index\.html$/.test(f)) urls.add(SITE + "/" + f.replace(/(^|\/)?index\.html$/, "").replace(/^\/?/, "").replace(/([^/])$/, "$1/"));
    else if (f === "llms.txt" || /^report\/data\/.+\.csv$/.test(f)) urls.add(SITE + "/" + f);
  }
  return [...urls].map((u) => u.replace(/\/\/$/, "/"));
}

if (process.argv[1]?.endsWith("indexnow.mjs")) {
  const urlList = urlsFor(process.argv.slice(2)).slice(0, 10000);
  if (!urlList.length) { console.log("[indexnow] nothing to send"); process.exit(0); }
  try {
    const r = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST", headers: { "Content-Type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host: "www.beatthepile.com", key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
      signal: AbortSignal.timeout(20000),
    });
    console.log(`[indexnow] ${urlList.length} urls → ${r.status}`);
  } catch (e) { console.log(`[indexnow] failed: ${e.message}`); }
}
