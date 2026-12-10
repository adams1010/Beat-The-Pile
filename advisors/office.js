// Dec 2 2026: the Advisor Office, the private back end of a career office (owner: "the back end of the entire school").
// Lives in the Advisor hub (/advisors/#office). Sheets + cleaning: /lib/officesheets.js (window.btpOffice).
// Server: lib/office.js (office_* actions), tables supabase/office.sql. Uses the hub's sign-in via window.advHub.
(function () {
  const O = window.btpOffice;
  const st = document.createElement("style");
  st.textContent = `
  .obar{display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin:0 0 14px}
  .obar h2{margin:0;font-size:21px}.obar .vis{font-size:13px;font-weight:600;border-radius:999px;padding:4px 10px;background:#E8EEFB;color:#1E3A8A}
  .osub{display:flex;gap:4px;overflow-x:auto;scrollbar-width:none;background:#fff;border:1px solid var(--line);border-radius:999px;padding:3px;margin:0 0 14px;max-width:100%}
  .osub::-webkit-scrollbar{display:none}
  .osub button{flex:none;font:inherit;font-size:14px;font-weight:600;border:0;background:none;border-radius:999px;padding:8px 14px;min-height:40px;color:var(--muted);cursor:pointer;white-space:nowrap}
  .osub button[aria-pressed=true]{background:var(--navy);color:#fff}
  .otools{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin:0 0 12px}
  .otools input[type=search],.otools select{font:inherit;font-size:16px;border:1px solid var(--line);border-radius:999px;padding:9px 14px;background:#fff;min-height:42px}
  .otools input[type=search]{flex:1 1 220px;min-width:0}
  .chipsrow{display:flex;gap:6px;flex-wrap:wrap;margin:0 0 12px}
  .chipsrow button{font:inherit;font-size:13.5px;font-weight:600;border:1px solid var(--line);background:#fff;border-radius:999px;padding:6px 12px;min-height:36px;cursor:pointer;color:#2B3850}
  .chipsrow button[aria-pressed=true]{border-color:var(--green);background:var(--tint);color:var(--ink)}
  .ogrid{background:#fff;border:1px solid var(--line);border-radius:10px;overflow:auto;max-height:70vh}
  .ogrid table{border-collapse:separate;border-spacing:0;font-size:14px;min-width:100%}
  .ogrid th{position:sticky;top:0;z-index:2;background:var(--navy);color:#fff;text-align:left;font-weight:600;font-size:13px;padding:10px 12px;white-space:nowrap;cursor:pointer;user-select:none}
  .ogrid th:first-child,.ogrid td:first-child{position:sticky;left:0;z-index:1}
  .ogrid th:first-child{z-index:3}
  .ogrid td{padding:10px 12px;border-top:1px solid #EEF1F6;vertical-align:top;background:#fff;max-width:320px;overflow-wrap:anywhere}
  .ogrid td:first-child{background:#F7F9FC;font-weight:600}
  .ogrid tr{cursor:pointer}.ogrid tr:hover td{background:#F7FAEE}
  .ogrid td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
  .ogrid td .clip{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
  .pill{display:inline-block;font-size:12.5px;font-weight:600;border-radius:999px;padding:3px 10px;white-space:nowrap;border:1px solid}
  .pill.done{background:#EAF5DC;border-color:#B5D77A;color:#2E5A12}.pill.go{background:#E8EEFB;border-color:#B7C6EE;color:#1E3A8A}
  .pill.wait{background:#FFF4DE;border-color:#F0D08A;color:#7A4B00}.pill.idle{background:#F1F3F7;border-color:#DCE2EC;color:#3A4560}.pill.stop{background:#FBE9E7;border-color:#F0B8B0;color:#8A2418}
  .tg{display:inline-block;font-size:12px;background:var(--bg);border-radius:8px;padding:2px 7px;margin:0 4px 4px 0}
  .ocards{display:none;flex-direction:column;gap:10px}
  .ocard{background:#fff;border:1px solid var(--line);border-radius:10px;padding:12px 14px;cursor:pointer}
  .ocard b{display:block;font-size:15.5px}.ocard .m{font-size:13.5px;color:var(--muted);margin-top:2px}
  .onsm{display:none}
  @media(max-width:720px){.ogrid{display:none}.ocards{display:flex}.nosm{display:none}.onsm{display:inline}}
  .dlg{border:0;border-radius:12px;padding:0;width:min(720px,96vw);max-height:90vh}
  .dlg::backdrop{background:rgba(6,10,44,.55)}
  .dlg .in{padding:20px;overflow:auto;max-height:90vh}
  .dlg h2{margin:0 0 4px;font-size:20px}
  .dlg .acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:16px;align-items:center}
  .mapt{width:100%;border-collapse:collapse;font-size:14px}.mapt td{padding:6px 4px;border-top:1px solid #EEF1F6}.mapt select{font:inherit;font-size:15px;border:1px solid var(--line);border-radius:8px;padding:6px 8px;width:100%}
  .linked{font-size:13px;color:#2E5A12;background:#EAF5DC;border-radius:8px;padding:8px 10px;margin-top:10px}
  .due{color:#8A2418;font-weight:600}
  `;
  document.head.appendChild(st);

  const H = () => window.advHub, $ = (s) => document.querySelector(s), esc = (v) => H().esc(v);
  const SUBS = [["dash", "Dashboard"], ["events", "Events"], ["outreach", "Outreach"], ["contacts", "Contacts"], ["ideas", "Brainstorm"], ["experiences", "Student experiences"]];
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const fmt = (d) => d ? new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "";
  const fmtShort = (d) => d ? new Date(d + "T12:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "";
  const T = { books: null, book: null, rows: null, err: "", setup: false, q: "", sem: "", status: "", sort: null, timer: 0, loading: false };
  try { T.bookId = localStorage.getItem("btp_office_book") || ""; } catch {}
  const sub = () => { const s = H().S.officeSub; return SUBS.some(([k]) => k === s) ? s : "dash"; };
  const setSub = (k) => { H().S.officeSub = k; T.q = ""; T.status = ""; T.sort = null; history.replaceState(null, "", "#office-" + k); render(); };
  const rowsOf = (sheet) => (T.rows || []).filter((r) => r.sheet === sheet);
  const pillOf = (v) => v ? `<span class="pill ${O.TONE[v] || "idle"}">${esc(v)}</span>` : "";

  async function load() {
    T.loading = true;
    try {
      const b = await H().api({ action: "office_books" }); T.books = b.books; T.colleagues = b.colleagues; T.school = b.school; T.err = ""; T.setup = false;
      const pick = T.books.find((x) => x.id === T.bookId) || T.books[0];
      T.book = pick || null;
      if (T.book) { const r = await H().api({ action: "office_rows", book: T.book.id }); T.rows = r.rows; T.book = r.book; try { localStorage.setItem("btp_office_book", T.book.id); } catch {} }
    } catch (e) { T.err = e.message; T.setup = /couldn't load/i.test(e.message); }
    T.loading = false; render();
  }
  function render() {
    const el = $("#main"); if (!el || H().S.tab !== "office") return;
    if (!T.books && !T.err) { el.innerHTML = `<p class="muted">Loading your office…</p>`; if (!T.loading) load(); return; }
    if (T.err) { el.innerHTML = `<div class="empty">${esc(T.setup ? "The Office is being set up. Check back soon." : T.err)} <button class="lk" type="button" id="oRetry">Try again</button></div>`; $("#oRetry").onclick = () => { T.err = ""; T.books = null; render(); }; return; }
    if (!T.book) { setupCard(el); return; }
    const flash = H().takeFlash ? H().takeFlash() : "";
    const vis = T.book.visibility === "school" ? `Everyone verified at ${esc(H().S.mine.school)}` : `Invite only · ${T.book.members.length + 1} ${T.book.members.length ? "people" : "person"}`;
    el.innerHTML = `${flash ? `<p class="ok" role="status" style="margin:0 0 12px">${esc(flash)}</p>` : ""}
      <div class="obar"><h2>${esc(T.book.name)}</h2><span class="vis">${vis}</span><span style="flex:1"></span>
        ${T.books.length > 1 ? `<select id="oBook" aria-label="Workspace" style="font:inherit;font-size:15px;border:1px solid var(--line);border-radius:999px;padding:7px 12px">${T.books.map((b) => `<option value="${esc(b.id)}"${b.id === T.book.id ? " selected" : ""}>${esc(b.name)}</option>`).join("")}</select>` : ""}
        <button class="btn sm" type="button" id="oShare">Sharing</button><button class="btn sm" type="button" id="oNewBook">New workspace</button></div>
      <div class="osub" role="group" aria-label="Office sections">${SUBS.map(([k, n]) => `<button type="button" data-sub="${k}" aria-pressed="${sub() === k}">${n}${k !== "dash" ? ` (${rowsOf(k).length})` : ""}</button>`).join("")}</div>
      <div id="oBody"></div>`;
    el.querySelectorAll("[data-sub]").forEach((b) => b.onclick = () => setSub(b.dataset.sub));
    if ($("#oBook")) $("#oBook").onchange = (e) => { T.bookId = e.target.value; T.books = null; render(); };
    $("#oShare").onclick = shareDlg; $("#oNewBook").onclick = () => setupDlg();
    if (sub() === "dash") dash($("#oBody")); else sheetView($("#oBody"), sub());
    clearInterval(T.timer); T.timer = setInterval(refresh, 60000);   // colleagues' edits show up within a minute
  }
  async function refresh() {
    if (document.hidden || H().S.tab !== "office" || !T.book || document.querySelector("dialog[open]")) return;
    try { const r = await H().api({ action: "office_rows", book: T.book.id }); const changed = JSON.stringify(r.rows) !== JSON.stringify(T.rows); T.rows = r.rows; if (changed) render(); } catch {}
  }

  // ── first-time setup ──────────────────────────────────────────────────────
  function setupCard(el) {
    const m = H().S.mine;
    el.innerHTML = `<section class="card"><h2>Your office's back end</h2><p class="sub">One place for everything your office tracks: employer events (who's coming, room, majors invited, registered and attended), outreach to companies, employer contacts, ideas for next semester and where your students interned. Shared with your colleagues, never shown to students.</p>
      <div class="feat" style="margin:0 0 16px"><div><b>Built from the sheet you use</b>Same columns: company, primary contact, event date, venue, majors invited, registered, attended, status. Bring your current sheet in with one upload.</div>
      <div><b>Post an event to students in one tap</b>Any event becomes a post for only the majors you invited, with RSVPs counted back into the row.</div>
      <div><b>Every semester, side by side</b>Fall, Spring and past years are filters, not separate tabs, so you can compare years.</div></div>
      <div class="form" style="grid-template-columns:minmax(0,1fr)"><label>Name it<input id="oName" maxlength="80" value="${esc((m.school || "Career") + " career office")}"></label>
      <div class="lbl">Who can open it<div class="togs" style="margin-top:6px"><label class="tog r"><input type="radio" name="ovis" value="school" checked><span>Every verified career specialist and staff member at ${esc(m.school)}</span></label><label class="tog r"><input type="radio" name="ovis" value="invite"><span>Only people I invite</span></label></div></div>
      <div><button class="btn pri" type="button" id="oCreate">Create the workspace</button></div></div></section>`;
    $("#oCreate").onclick = async () => { const b = $("#oCreate"); b.disabled = true;
      try { const r = await H().api({ action: "office_book_save", name: $("#oName").value, visibility: document.querySelector("input[name=ovis]:checked").value }); T.bookId = r.book.id; T.books = null; H().S.officeSub = "events"; render(); }
      catch (e) { alert(e.message); b.disabled = false; } };
  }
  function setupDlg() {
    const d = dlg(`<h2>New workspace</h2><p class="sub">For another team or another year. Each workspace has its own events, contacts and sharing.</p>
      <div class="form" style="grid-template-columns:minmax(0,1fr)"><label>Name<input id="nbName" maxlength="80" placeholder="ISE career advising"></label>
      <div class="lbl">Who can open it<div class="togs" style="margin-top:6px"><label class="tog r"><input type="radio" name="nbv" value="school" checked><span>Everyone verified at ${esc(H().S.mine.school)}</span></label><label class="tog r"><input type="radio" name="nbv" value="invite"><span>Only people I invite</span></label></div></div></div>
      <div class="acts"><button class="btn pri" type="button" id="nbGo">Create</button><button class="btn" type="button" data-close>Cancel</button></div>`);
    d.querySelector("#nbGo").onclick = async () => { try { const r = await H().api({ action: "office_book_save", name: d.querySelector("#nbName").value, visibility: d.querySelector("input[name=nbv]:checked").value }); d.close(); T.bookId = r.book.id; T.books = null; render(); } catch (e) { alert(e.message); } };
  }
  function shareDlg() {
    const b = T.book, inv = new Set(b.members.map((m) => m.key));
    const d = dlg(`<h2>Sharing</h2><p class="sub">Students never see this workspace. Made by ${esc(b.owner)}.</p>
      <div class="form" style="grid-template-columns:minmax(0,1fr)"><label>Name<input id="shName" maxlength="80" value="${esc(b.name)}"></label>
      ${b.mine ? `<div class="lbl">Who can open it<div class="togs" style="margin-top:6px"><label class="tog r"><input type="radio" name="shv" value="school" ${b.visibility === "school" ? "checked" : ""}><span>Every verified career specialist and staff member at ${esc(H().S.mine.school)}</span></label><label class="tog r"><input type="radio" name="shv" value="invite" ${b.visibility === "invite" ? "checked" : ""}><span>Only people I invite</span></label></div></div>
      <div class="lbl">Colleagues at ${esc(H().S.mine.school)} with the staff badge
        ${T.colleagues.length ? `<div class="list" style="margin-top:6px">${T.colleagues.map((c) => `<div class="row" style="align-items:center"><div class="rmain"><b class="t">${esc(c.name)}</b><div class="meta">${esc(c.role)}</div></div>${b.visibility === "invite" ? (inv.has(c.key) ? `<button class="btn sm" type="button" data-un="${esc(c.key)}">Remove</button>` : `<button class="btn sm pri" type="button" data-in="${esc(c.key)}">Add</button>`) : `<span class="small muted">Can open it</span>`}</div>`).join("")}</div>`
          : `<p class="small muted" style="margin:6px 0 0">No colleagues have the staff badge yet. Send them <a href="/advisors/">beatthepile.com/advisors</a>: getting verified takes about two minutes.</p>`}</div>` : `<p class="small muted">Only ${esc(b.owner)} can change who's in it.</p>`}</div>
      <div class="acts"><button class="btn pri" type="button" id="shSave">Save</button><button class="btn" type="button" data-close>Close</button>${b.mine ? `<button class="lk red" type="button" id="shDel" style="margin-left:auto">Delete workspace</button>` : ""}</div>`);
    const save = async () => { const v = d.querySelector("input[name=shv]:checked"); const r = await H().api({ action: "office_book_save", id: b.id, name: d.querySelector("#shName").value, visibility: v ? v.value : b.visibility }); T.book = { ...T.book, ...r.book }; return r; };
    d.querySelector("#shSave").onclick = async () => { try { await save(); d.close(); T.books = null; render(); } catch (e) { alert(e.message); } };
    d.querySelectorAll("[data-in],[data-un]").forEach((x) => x.onclick = async () => {
      try { const r = await H().api({ action: x.dataset.in ? "office_invite" : "office_uninvite", book: b.id, key: x.dataset.in || x.dataset.un }); T.book = r.book; d.close(); shareDlg(); } catch (e) { alert(e.message); } });
    if (d.querySelector("#shDel")) d.querySelector("#shDel").onclick = async () => { const t = prompt(`Type DELETE to delete "${b.name}" and every row in it. This can't be undone.`); if (t !== "DELETE") return;
      try { await H().api({ action: "office_book_delete", book: b.id, confirm: "DELETE" }); d.close(); T.bookId = ""; T.books = null; render(); } catch (e) { alert(e.message); } };
  }
  function dlg(html) {
    const d = document.createElement("dialog"); d.className = "dlg"; d.innerHTML = `<div class="in">${html}</div>`; document.body.appendChild(d);
    d.addEventListener("close", () => d.remove()); d.querySelectorAll("[data-close]").forEach((b) => b.onclick = () => d.close()); d.showModal(); return d;
  }

  // ── dashboard ─────────────────────────────────────────────────────────────
  function dash(el) {
    const ev = rowsOf("events"), t = today(), sems = [...new Set(ev.map((r) => O.semesterOf(r.data.date)).filter(Boolean))].sort(semSort);
    const cur = O.semesterOf(t), sel = T.sem && sems.includes(T.sem) ? T.sem : sems.includes(cur) ? cur : sems[0] || cur;
    const inSem = ev.filter((r) => O.semesterOf(r.data.date) === sel);
    const done = inSem.filter((r) => r.data.status === "Completed"), up = ev.filter((r) => r.data.date >= t && r.data.status !== "Canceled").sort((a, b) => a.data.date.localeCompare(b.data.date));
    const both = done.filter((r) => r.data.registered !== "" && r.data.attended !== "" && r.data.registered > 0);
    const reg = done.reduce((n, r) => n + (+r.data.registered || 0), 0), att = done.reduce((n, r) => n + (+r.data.attended || 0), 0);
    const show = both.length ? Math.round(100 * both.reduce((n, r) => n + +r.data.attended, 0) / both.reduce((n, r) => n + +r.data.registered, 0)) : null;
    const out = rowsOf("outreach"), dueSoon = out.filter((r) => r.data.followUp && r.data.followUp <= addDays(t, 7) && !["Scheduled", "Declined"].includes(r.data.stage)).sort((a, b) => a.data.followUp.localeCompare(b.data.followUp));
    const pipe = {}; out.forEach((r) => pipe[r.data.stage] = (pipe[r.data.stage] || 0) + 1);
    const yr = O.yearOf(t), byCo = {}, byMaj = {};
    ev.filter((r) => O.yearOf(r.data.date) === yr && r.data.status === "Completed").forEach((r) => { byCo[r.data.company] = (byCo[r.data.company] || 0) + (+r.data.attended || 0); (r.data.majors || []).forEach((m) => byMaj[m] = (byMaj[m] || 0) + 1); });
    const years = {}; ev.forEach((r) => { const y = O.yearOf(r.data.date); if (!y) return; const o = years[y] ||= { n: 0, done: 0, reg: 0, att: 0 }; o.n++; if (r.data.status === "Completed") { o.done++; o.reg += +r.data.registered || 0; o.att += +r.data.attended || 0; } });
    const bars = (obj, unit) => { const L = Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, 8), mx = Math.max(1, ...L.map((x) => x[1]));
      return L.length ? `<div class="bars">${L.map(([k, n]) => `<div class="bar"><span class="l">${esc(k)}</span><span class="n">${n}</span><span class="t"><i style="width:${Math.round(n / mx * 100)}%"></i></span></div>`).join("")}</div>` : `<p class="small muted" style="margin:0">Nothing yet${unit ? " " + unit : ""}.</p>`; };
    if (!ev.length && !out.length && !rowsOf("contacts").length) {
      el.innerHTML = `<section class="card"><h2>Start with what you already have</h2><p class="sub">Upload the spreadsheet your office uses now, or add your first event.</p>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button class="btn pri" type="button" id="dImp">Upload my spreadsheet</button><button class="btn" type="button" id="dAdd">Add an event</button></div>
        <p class="small muted" style="margin:12px 0 0">In Google Sheets: File, Download, Comma-separated values (.csv), one tab at a time. Excel: Save As, CSV.</p></section>`;
      $("#dImp").onclick = () => importDlg("events"); $("#dAdd").onclick = () => editDlg("events"); return;
    }
    el.innerHTML = `${sems.length > 1 ? `<div class="chipsrow" role="group" aria-label="Semester">${sems.map((s) => `<button type="button" data-sem="${esc(s)}" aria-pressed="${s === sel}">${esc(s)}</button>`).join("")}</div>` : ""}
      <div class="tiles"><div class="tile"><b>${inSem.length}</b><span>events in ${esc(sel)} · ${done.length} done</span></div>
        <div class="tile"><b>${reg.toLocaleString()}</b><span>registered at completed events</span></div>
        <div class="tile"><b>${att.toLocaleString()}</b><span>attended${show != null ? ` · ${show}% showed up` : ""}</span></div>
        <div class="tile"><b>${new Set(inSem.map((r) => r.data.company.toLowerCase())).size}</b><span>companies this semester</span></div></div>
      <div class="two"><section class="card"><h2>Coming up</h2><p class="sub">Events from today on.</p>
        ${up.length ? `<div class="list">${up.slice(0, 7).map((r) => `<div class="row" data-open="${esc(r.id)}" style="cursor:pointer"><div class="date"><span>${esc(new Date(r.data.date + "T12:00").toLocaleDateString("en-US", { month: "short" }))}</span><b>${+r.data.date.slice(8)}</b></div><div class="rmain"><b class="t">${esc(r.data.company)}${r.data.type ? ` · ${esc(r.data.type)}` : ""}</b><div class="meta">${esc([r.data.time, r.data.venue].filter(Boolean).join(" · "))}</div><div class="chips">${pillOf(r.data.status)}${r.data.pickId ? `<i>Posted to students</i>` : ""}</div></div>${doorSoon(r.data.date) ? `<button class="btn sm" type="button" data-door="${esc(r.id)}" style="align-self:center;flex:none">Door QR${(r.data.checkins || []).length ? ` · ${(r.data.checkins || []).length}` : ""}</button>` : ""}</div>`).join("")}</div>` : `<div class="empty">Nothing scheduled.</div>`}</section>
        <section class="card"><h2>Follow-ups due</h2><p class="sub">Outreach with a follow-up date in the next 7 days or past.</p>
        ${dueSoon.length ? `<div class="list">${dueSoon.slice(0, 7).map((r) => `<div class="row" data-open="${esc(r.id)}" style="cursor:pointer"><div class="rmain"><b class="t">${esc(r.data.company)}</b><div class="meta"><span class="${r.data.followUp < t ? "due" : ""}">${r.data.followUp < t ? "Overdue · " : ""}${esc(fmtShort(r.data.followUp))}</span>${r.data.contact ? " · " + esc(r.data.contact) : ""}</div><div class="chips">${pillOf(r.data.stage)}</div></div></div>`).join("")}</div>` : `<div class="empty">You're caught up.</div>`}
        ${out.length ? `<h3 style="margin:16px 0 6px">Outreach</h3><div class="chips">${Object.entries(pipe).map(([k, n]) => `${pillOf(k)} <span class="small">${n}</span>`).join(" ")}</div>` : ""}</section></div>
      <div class="two"><section class="card"><h2>Who brought students in</h2><p class="sub">Attendance by company, ${esc(yr)} school year.</p>${bars(byCo, "this school year")}</section>
        <section class="card"><h2>Majors you reached</h2><p class="sub">Completed events per major invited, ${esc(yr)}.</p>${bars(byMaj, "this school year")}</section></div>
      ${Object.keys(years).length > 1 ? `<section class="card"><h2>Year over year</h2><div class="tw"><table class="go"><thead><tr><th>School year</th><th>Events</th><th>Completed</th><th>Registered</th><th>Attended</th></tr></thead><tbody>${Object.entries(years).sort((a, b) => b[0].localeCompare(a[0])).map(([y, o]) => `<tr><td>${esc(y)}</td><td>${o.n}</td><td>${o.done}</td><td>${o.reg.toLocaleString()}</td><td>${o.att.toLocaleString()}</td></tr>`).join("")}</tbody></table></div></section>` : ""}`;
    el.querySelectorAll("[data-sem]").forEach((b) => b.onclick = () => { T.sem = b.dataset.sem; render(); });
    el.querySelectorAll("[data-open]").forEach((b) => b.onclick = (e) => { if (e.target.closest("[data-door]")) return; const r = T.rows.find((x) => x.id === b.dataset.open); if (r) editDlg(r.sheet, r); });
    el.querySelectorAll("[data-door]").forEach((b) => b.onclick = () => { const r = T.rows.find((x) => x.id === b.dataset.door); if (r) doorDlg(r); });
  }
  // the door QR button shows on events from yesterday through tomorrow (US Eastern), the days check-in is open
  function doorSoon(date) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ""))) return false;
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
    const diff = (Date.parse(date + "T12:00:00Z") - Date.parse(today + "T12:00:00Z")) / 864e5;
    return diff >= -1 && diff <= 1;
  }
  const addDays = (d, n) => { const x = new Date(d + "T12:00"); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`; };
  const semSort = (a, b) => { const k = (s) => { const [t, y] = s.split(" "); return +y * 10 + ({ Spring: 1, Summer: 2, Fall: 3 }[t] || 0); }; return k(b) - k(a); };

  // ── a sheet ───────────────────────────────────────────────────────────────
  function cellHtml(c, v, r) {
    if (v == null || v === "" || (Array.isArray(v) && !v.length)) return c.k === "registered" && r?.data.pickId && goingOf(r.data.pickId) != null ? `<span class="muted" title="RSVPs on Beat the Pile">${goingOf(r.data.pickId)} RSVP</span>` : "";
    if (c.type === "status") return pillOf(v);
    if (c.type === "date") return esc(fmtShort(v) + (v.slice(0, 4) !== String(new Date().getFullYear()) ? ", " + v.slice(0, 4) : ""));
    if (c.type === "tags") return v.map((x) => `<span class="tg">${esc(x)}</span>`).join("");
    if (c.type === "link") return `<a href="${esc(v)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Open</a>`;
    if (c.type === "long") return `<span class="clip">${esc(v)}</span>`;
    return esc(v);
  }
  const goingOf = (pid) => { const p = (H().S.mine?.picks || []).find((x) => x.id === pid); return p ? p.going || 0 : null; };
  function sheetView(el, sheet) {
    const S = O.SHEETS[sheet], cols = S.cols.filter((c) => c.type !== "hidden"), statusCol = cols.find((c) => c.type === "status");
    let rows = rowsOf(sheet);
    const sems = sheet === "events" ? [...new Set(rows.map((r) => O.semesterOf(r.data.date) || "No date"))].sort((a, b) => a === "No date" ? 1 : b === "No date" ? -1 : semSort(a, b)) : [];
    if (sheet === "events" && T.sem && sems.includes(T.sem)) rows = rows.filter((r) => (O.semesterOf(r.data.date) || "No date") === T.sem);
    if (T.status) rows = rows.filter((r) => r.data[statusCol?.k] === T.status);
    if (T.q) { const w = T.q.toLowerCase().split(/\s+/).filter(Boolean); rows = rows.filter((r) => { const hay = Object.values(r.data).flat().join(" ").toLowerCase(); return w.every((x) => hay.includes(x)); }); }
    const sk = T.sort || (sheet === "events" ? { k: "date", d: -1 } : sheet === "outreach" ? { k: "followUp", d: 1 } : { k: cols[0].k, d: 1 });
    rows = rows.slice().sort((a, b) => { const x = a.data[sk.k], y = b.data[sk.k]; const ex = x === "" || x == null, ey = y === "" || y == null; if (ex !== ey) return ex ? 1 : -1;
      return (typeof x === "number" && typeof y === "number" ? x - y : String(Array.isArray(x) ? x.join() : x).localeCompare(String(Array.isArray(y) ? y.join() : y))) * sk.d; });
    el.innerHTML = `${sems.length > 1 ? `<div class="chipsrow" role="group" aria-label="Semester"><button type="button" data-sem="" aria-pressed="${!T.sem}">Every semester</button>${sems.map((s) => `<button type="button" data-sem="${esc(s)}" aria-pressed="${T.sem === s}">${esc(s)}</button>`).join("")}</div>` : ""}
      <div class="otools"><input type="search" id="oQ" placeholder="Search ${esc(S.name.toLowerCase())}" value="${esc(T.q)}" aria-label="Search">
        ${statusCol ? `<select id="oSt" aria-label="${esc(statusCol.label)}"><option value="">Any ${esc(statusCol.label.toLowerCase())}</option>${statusCol.opts.map((o) => `<option${o === T.status ? " selected" : ""}>${esc(o)}</option>`).join("")}</select>` : ""}
        <button class="btn pri" type="button" id="oAdd">Add ${esc(S.one)}</button><button class="btn" type="button" id="oImp">Upload sheet</button><button class="btn" type="button" id="oExp">Download CSV</button></div>
      ${rows.length ? `<div class="ogrid"><table><thead><tr>${cols.map((c) => `<th data-sort="${c.k}" style="min-width:${c.w}px" aria-sort="${sk.k === c.k ? (sk.d > 0 ? "ascending" : "descending") : "none"}">${esc(c.label)}${sk.k === c.k ? (sk.d > 0 ? " ↑" : " ↓") : ""}</th>`).join("")}</tr></thead>
        <tbody>${rows.map((r) => `<tr data-id="${esc(r.id)}" tabindex="0">${cols.map((c) => `<td class="${c.type === "num" ? "n" : ""}">${cellHtml(c, r.data[c.k], r)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>
        <div class="ocards">${rows.map((r) => { const d = r.data, first = d[cols[0].k];
          return `<div class="ocard" data-id="${esc(r.id)}" tabindex="0"><b>${esc(first)}${sheet === "events" && d.type ? ` · ${esc(d.type)}` : ""}</b><div class="m">${esc([d.date ? fmt(d.date) : "", d.venue || d.title || d.contact || d.company || "", d.registered !== "" && d.registered != null ? `${d.registered} registered` : "", d.attended !== "" && d.attended != null ? `${d.attended} attended` : ""].filter(Boolean).join(" · "))}</div><div class="chips">${statusCol ? pillOf(d[statusCol.k]) : ""}${r.data.pickId ? "<i>Posted to students</i>" : ""}</div></div>`; }).join("")}</div>
        <p class="small muted" style="margin:8px 0 0">${rows.length} ${rows.length === 1 ? S.one : S.name.toLowerCase()} shown. <span class="nosm">Click a row to open it. Click a column name to sort.</span><span class="onsm">Tap one to open it.</span></p>`
        : `<div class="empty">${rowsOf(sheet).length ? "Nothing matches. Clear the search or pick another semester." : `No ${esc(S.name.toLowerCase())} yet. Add one, or upload the sheet you use now.`}</div>`}`;
    el.querySelectorAll("[data-sem]").forEach((b) => b.onclick = () => { T.sem = b.dataset.sem; render(); });
    const q = $("#oQ"); q.oninput = () => { T.q = q.value; clearTimeout(T.qt); T.qt = setTimeout(() => { render(); const n = $("#oQ"); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 200); };
    if ($("#oSt")) $("#oSt").onchange = (e) => { T.status = e.target.value; render(); };
    $("#oAdd").onclick = () => editDlg(sheet); $("#oImp").onclick = () => importDlg(sheet); $("#oExp").onclick = () => exportCSV(sheet, rows);
    el.querySelectorAll("th[data-sort]").forEach((th) => th.onclick = () => { const k = th.dataset.sort; T.sort = { k, d: sk.k === k ? -sk.d : 1 }; render(); });
    el.querySelectorAll("[data-id]").forEach((tr) => { const open = () => { const r = T.rows.find((x) => x.id === tr.dataset.id); if (r) editDlg(sheet, r); }; tr.onclick = open; tr.onkeydown = (e) => { if (e.key === "Enter") open(); }; });
  }

  // ── add / edit a row ──────────────────────────────────────────────────────
  function field(c, v) {
    const id = "f_" + c.k, L = `<span>${esc(c.label)}${c.req ? "" : ` <span class="hint">· optional</span>`}</span>`;
    if (c.type === "long") return `<label class="full">${L}<textarea id="${id}" maxlength="3000">${esc(v || "")}</textarea></label>`;
    if (c.type === "status" || c.type === "choice") return `<label>${L}<select id="${id}">${(c.type === "choice" && !c.opts.includes("") ? [""] : []).concat(c.opts).map((o) => `<option value="${esc(o)}"${o === (v ?? (c.type === "status" ? c.opts[0] : "")) ? " selected" : ""}>${esc(o || "Pick one")}</option>`).join("")}</select></label>`;
    if (c.type === "date") return `<label>${L}<input id="${id}" type="date" value="${esc(v || "")}"></label>`;
    if (c.type === "num") return `<label>${L}<input id="${id}" inputmode="numeric" value="${esc(v ?? "")}"></label>`;
    if (c.type === "tags") return `<div class="full lbl">${L.replace("</span>", ` <span class="hint">· pick as many as you need</span></span>`)}<div class="pickbox" id="${id}" data-multi="${c.k}"></div></div>`;
    if (c.type === "link") return `<label class="full">${L}<input id="${id}" inputmode="url" placeholder="https://" value="${esc(v || "")}"></label>`;
    if (c.type === "company") return `<label>${L}<input id="${id}" data-pick="company" value="${esc(v || "")}" placeholder="Start typing a company name"></label>`;
    if (c.type === "major") return `<label>${L}<input id="${id}" data-pick="major" value="${esc(v || "")}" placeholder="Type or pick a major"></label>`;
    return `<label${c.k === "idea" ? ' class="full"' : ""}>${L}<input id="${id}" maxlength="200" value="${esc(v || "")}"></label>`;
  }
  function editDlg(sheet, row) {
    const S = O.SHEETS[sheet], cols = S.cols.filter((c) => c.type !== "hidden"), d0 = row ? row.data : {};
    const going = row?.data.pickId ? goingOf(row.data.pickId) : null;
    const d = dlg(`<h2>${row ? esc(d0[cols[0].k] || "Edit") : "Add " + esc(S.one)}</h2>${row ? `<p class="sub">Last edited by ${esc(row.by || "you")}${row.updated ? `, ${esc(new Date(row.updated).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}` : ""}.</p>` : `<p class="sub">Only your office sees this.</p>`}
      <div class="form">${cols.map((c) => field(c, d0[c.k])).join("")}</div>
      ${sheet === "events" ? (row?.data.pickId ? `<p class="linked">Posted to students${going != null ? ` · ${going} going so far` : ""}. Their RSVPs show here.</p>` : `<p class="small muted" style="margin:12px 0 0">Ready for students? Post to students makes a post for only the majors you invited, with RSVPs, and links it back here.</p>`) : ""}
      ${sheet === "events" && going ? `<p class="small" style="margin:6px 0 0"><button class="lk" type="button" id="useRsvp">Use ${going} as Registered</button></p>` : ""}
      ${sheet === "events" && row ? `<p class="small" style="margin:8px 0 0"><button class="lk" type="button" id="doorQR">Door check-in QR</button>${(row.data.checkins || []).length ? ` · ${(row.data.checkins || []).length} checked in` : ""}</p>` : ""}
      <p class="err" id="eErr" role="alert" hidden></p>
      <div class="acts"><button class="btn pri" type="button" id="eSave">Save</button>${sheet === "events" && !row?.data.pickId ? `<button class="btn" type="button" id="ePost">Save and post to students</button>` : ""}<button class="btn" type="button" data-close>Cancel</button>${row ? `<button class="lk red" type="button" id="eDel" style="margin-left:auto">Delete</button>` : ""}</div>`);
    // Dec 2: majors = the pick-several box, company/major = type-ahead lists (pick.js), never a native datalist
    const P = window.btpPick, multis = {};
    const majorsSrc = () => H().S.schoolMajors || H().S.majorsList || [], cosSrc = () => H().S.companyNames || [];
    if (P) {
      d.querySelectorAll("[data-multi]").forEach((el) => { const k = el.dataset.multi;
        multis[k] = P.multi(el, { values: d0[k] || [], max: 30, what: "major", placeholder: "Start typing a major, like Mechanical", load: P.list(majorsSrc) }); });
      d.querySelectorAll("[data-pick]").forEach((el) => P.attach(el, { load: P.list(el.dataset.pick === "major" ? majorsSrc : cosSrc), other: true, otherLabel: "Not listed, use", empty: true, emptyMax: 300 }));
    }
    const read = () => { const o = { ...d0 }; cols.forEach((c) => { if (multis[c.k]) { o[c.k] = multis[c.k].get(); return; } const x = d.querySelector("#f_" + c.k); if (x) o[c.k] = x.value; }); return o; };
    const err = (m) => { const e = d.querySelector("#eErr"); e.textContent = m; e.hidden = !m; };
    const save = async () => { const r = await H().api({ action: "office_row_save", book: T.book.id, sheet, id: row?.id, data: read() });
      const i = T.rows.findIndex((x) => x.id === r.row.id); if (i >= 0) T.rows[i] = r.row; else T.rows.push(r.row); return r.row; };
    d.querySelector("#eSave").onclick = async () => { try { await save(); d.close(); render(); } catch (e) { err(e.message); } };
    if (d.querySelector("#useRsvp")) d.querySelector("#useRsvp").onclick = () => { d.querySelector("#f_registered").value = going; };
    if (d.querySelector("#doorQR")) d.querySelector("#doorQR").onclick = () => { d.close(); doorDlg(row); };
    if (d.querySelector("#ePost")) d.querySelector("#ePost").onclick = async () => {
      let saved; try { saved = await save(); } catch (e) { err(e.message); return; }
      d.close(); const x = saved.data, years = [];
      H().startPost({ kind: "event", title: `${x.type && x.type !== "Other" ? x.type : "Event"} with ${x.company}`, date: x.date, time: x.time, place: x.venue, url: x.regLink, note: "",
        companies: [x.company], majors: x.majors || [], years, only: !!(x.majors || []).length, rsvp: true },
        async (pick) => { const r = await H().api({ action: "office_row_save", book: T.book.id, sheet: "events", id: saved.id, data: { ...x, pickId: pick.id } }); const i = T.rows.findIndex((y) => y.id === saved.id); if (i >= 0) T.rows[i] = r.row; });
    };
    if (d.querySelector("#eDel")) d.querySelector("#eDel").onclick = async () => { if (!confirm(`Delete this ${S.one}? Everyone in this workspace loses it.`)) return;
      try { await H().api({ action: "office_row_delete", book: T.book.id, id: row.id }); T.rows = T.rows.filter((x) => x.id !== row.id); d.close(); render(); } catch (e) { err(e.message); } };
  }

  // ── door check-in (Dec 2): a QR for the door; students tap Check in, Attended counts itself (lib/office.js) ──
  const loadQR = () => window.qrcode ? Promise.resolve() : (loadQR.p ||= new Promise((ok) => { const sc = document.createElement("script"); sc.src = "/fair/qrcode.js"; sc.onload = ok; sc.onerror = ok; document.head.appendChild(sc); }));
  async function doorDlg(row) {
    const x = row.data, title = `${x.type && x.type !== "Other" ? x.type : "Event"}${x.company ? " with " + x.company : ""}`;
    const d = dlg(`<h2>Door check-in</h2><p class="sub">${esc(title)}${x.date ? " · " + esc(fmt(x.date)) : ""}${x.time ? " · " + esc(x.time) : ""}</p><div id="qrBody">Loading…</div>
      <div class="acts"><button class="btn pri" type="button" id="qrScreen">Show on a screen</button><button class="btn" type="button" id="qrPrint">Print the QR</button><button class="btn" type="button" id="qrCsv">Download the list</button><button class="btn" type="button" data-close>Close</button></div>`);
    let data = null;
    const paint = async () => {
      try { data = await H().api({ action: "office_checkin", book: T.book.id, id: row.id }); } catch (e) { d.querySelector("#qrBody").innerHTML = `<p class="err">${esc(e.message)}</p>`; return; }
      await loadQR();
      let svg = ""; try { const q = window.qrcode(0, "M"); q.addData(data.url); q.make(); svg = q.createSvgTag({ cellSize: 6, margin: 2, scalable: true }); } catch {}
      const L = data.checkins || [];
      d.querySelector("#qrBody").innerHTML = `<div class="qrbox" id="qrPrintable" style="text-align:center"><div style="max-width:260px;margin:8px auto">${svg}</div>
          <p style="margin:4px 0 0;font-weight:600">Scan to check in</p><p class="small muted" style="margin:2px 0 0;word-break:break-all">${esc(data.url)}</p></div>
        <p class="small muted">Put it on the door or a screen. Students tap Check in (signed in to Beat the Pile); their name, major and class year land here and Attended counts itself. ${data.open ? "Check-in is open now." : "Check-in opens the day before the event and closes the day after."}</p>
        <h3 style="margin:14px 0 6px;font-size:15px">Checked in: ${L.length.toLocaleString()}</h3>
        ${L.length ? `<div class="cklist" style="max-height:240px;overflow:auto">${L.slice().reverse().map((c) => `<div style="display:flex;justify-content:space-between;gap:10px;padding:6px 0;border-top:1px solid #EEF1F6;font-size:14px"><span style="min-width:0">${c.handle ? `<a href="/u/${encodeURIComponent(c.handle)}" target="_blank" rel="noopener">${esc(c.name)}</a>` : esc(c.name)}<small class="muted" style="display:block">${esc([c.major, c.grad ? "Class of " + c.grad : ""].filter(Boolean).join(" · "))}</small></span><small class="muted" style="white-space:nowrap;flex:none">${esc(new Date(c.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }))}</small></div>`).join("")}</div>` : `<p class="small muted">Nobody yet. This list refreshes every 20 seconds while it's open.</p>`}`;
    };
    await paint();
    const timer = setInterval(() => { if (!d.open) { clearInterval(timer); return; } paint(); }, 20000);
    // a big QR for a TV or laptop at the door, no print dialog
    d.querySelector("#qrScreen").onclick = () => { const w = window.open("", "_blank"); if (!w) return; w.document.write(`<!doctype html><title>Check in</title><meta name="viewport" content="width=device-width,initial-scale=1"><body style="margin:0;min-height:100vh;display:flex;flex-direction:column;align-items:center;justify-content:center;font-family:Geist,-apple-system,Segoe UI,sans-serif;background:#fff;color:#060A2C;text-align:center;padding:24px;box-sizing:border-box">
      <h1 style="font-size:clamp(32px,6vw,64px);margin:0 0 4px">Check in</h1><p style="font-size:clamp(18px,3vw,30px);margin:0 0 18px">${esc(title)}</p><div style="width:min(70vh,80vw)">${(d.querySelector("#qrPrintable svg")?.outerHTML || "").replace(/width="[^"]*"|height="[^"]*"/g, "")}</div>
      <p style="font-size:clamp(16px,2.2vw,24px);color:#55627A;margin:18px 0 0">Open your phone camera, scan, tap Check in.</p></body>`); w.document.close(); };
    d.querySelector("#qrPrint").onclick = () => { const w = window.open("", "_blank"); if (!w) return; w.document.write(`<!doctype html><title>Check in</title><body style="font-family:sans-serif;text-align:center;padding:40px">
      <h1 style="font-size:34px;margin:0 0 6px">Check in</h1><p style="font-size:20px;margin:0 0 20px">${esc(title)}</p><div style="width:420px;margin:0 auto">${d.querySelector("#qrPrintable svg")?.outerHTML || ""}</div>
      <p style="font-size:16px;color:#555">Scan with your phone camera, then tap Check in.</p><p style="font-size:13px;color:#777;word-break:break-all">${esc(data ? data.url : "")}</p><script>print()<\/script></body>`); w.document.close(); };
    d.querySelector("#qrCsv").onclick = () => { const L = (data && data.checkins) || []; const q = (v) => `"${String(v ?? "").replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
      const csv = [["Name", "Major", "Class year", "Profile", "Checked in"], ...L.map((c) => [c.name, c.major, c.grad || "", c.handle ? "https://www.beatthepile.com/u/" + c.handle : "", c.at])].map((r) => r.map(q).join(",")).join("\r\n");
      const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv" })); a.download = "check-ins.csv"; a.click(); };
  }

  // ── upload a spreadsheet ──────────────────────────────────────────────────
  function importDlg(sheet0) {
    const d = dlg(`<h2>Upload your spreadsheet</h2><p class="sub">Bring in the sheet your office uses now. We match its column names to ours, and you can fix any match before anything is saved.</p>
      <div class="form" style="grid-template-columns:minmax(0,1fr)"><label>Put it in<select id="iSheet">${Object.entries(O.SHEETS).map(([k, s]) => `<option value="${k}"${k === sheet0 ? " selected" : ""}>${esc(s.name)}</option>`).join("")}</select></label>
      <label>File <span class="hint">· .csv (Google Sheets: File, Download, Comma-separated values, one tab at a time. Excel: Save As, CSV)</span><input id="iFile" type="file" accept=".csv,.tsv,.txt,text/csv"></label></div>
      <div id="iMap"></div><p class="err" id="iErr" role="alert" hidden></p>
      <div class="acts"><button class="btn pri" type="button" id="iGo" disabled>Add rows</button><button class="btn" type="button" data-close>Cancel</button></div>`);
    let grid = null;
    const err = (m) => { const e = d.querySelector("#iErr"); e.textContent = m; e.hidden = !m; };
    const paint = () => {
      const sheet = d.querySelector("#iSheet").value, S = O.SHEETS[sheet], cols = S.cols.filter((c) => c.type !== "hidden"); if (!grid) return;
      const head = grid[0], body = grid.slice(1);
      d.querySelector("#iMap").innerHTML = `<h3 style="margin:14px 0 6px">${body.length} row${body.length === 1 ? "" : "s"} found. Check the matches:</h3>
        <div class="tw"><table class="mapt"><tbody>${head.map((h, i) => { const k = O.headerKey(sheet, h); return `<tr><td style="width:45%"><b>${esc(h || "(no name)")}</b><div class="small muted">${esc(String(body[0]?.[i] ?? "").slice(0, 60))}</div></td><td><select data-col="${i}"><option value="">Skip this column</option>${cols.map((c) => `<option value="${c.k}"${c.k === k ? " selected" : ""}>${esc(c.label)}</option>`).join("")}</select></td></tr>`; }).join("")}</tbody></table></div>`;
      d.querySelector("#iGo").disabled = !body.length;
    };
    d.querySelector("#iSheet").onchange = paint;
    d.querySelector("#iFile").onchange = async (e) => { err(""); const f = e.target.files[0]; if (!f) return;
      if (f.size > 4e6) { err("That file is over 4 MB. Split it into smaller CSVs."); return; }
      if (/\.xlsx?$/i.test(f.name)) { err("That's an Excel file. Save it as CSV first (File, Save As, CSV), then upload the CSV."); return; }
      grid = O.parseCSV(await f.text()); if (grid.length < 2) { err("No rows found. Check the file has a header row and data."); grid = null; return; } paint(); };
    d.querySelector("#iGo").onclick = async () => {
      const sheet = d.querySelector("#iSheet").value, map = [...d.querySelectorAll("[data-col]")].map((s) => s.value);
      const tagsK = O.SHEETS[sheet].cols.filter((c) => c.type === "tags").map((c) => c.k);
      const rows = grid.slice(1).map((r) => { const o = {}; map.forEach((k, i) => { if (!k) return; const v = String(r[i] ?? "").trim(); if (!v) return; o[k] = o[k] && !tagsK.includes(k) ? o[k] + " · " + v : (tagsK.includes(k) && o[k] ? o[k] + ", " + v : v); }); return o; });
      if (!map.some(Boolean)) { err("Match at least one column."); return; }
      const b = d.querySelector("#iGo"); b.disabled = true; b.textContent = "Adding…";
      try { const r = await H().api({ action: "office_import", book: T.book.id, sheet, rows }); d.close(); T.books = null; H().S.officeSub = sheet;
        alert(`Added ${r.added} row${r.added === 1 ? "" : "s"}.${r.skipped.length ? ` Skipped ${r.skipped.length} with no ${O.SHEETS[sheet].cols.find((c) => c.req).label.toLowerCase()} (spreadsheet rows ${r.skipped.slice(0, 12).join(", ")}${r.skipped.length > 12 ? "…" : ""}).` : ""}`); render(); }
      catch (e) { err(e.message); b.disabled = false; b.textContent = "Add rows"; }
    };
  }
  function exportCSV(sheet, rows) {
    const cols = O.SHEETS[sheet].cols.filter((c) => c.type !== "hidden");
    const q = (v) => `"${String(Array.isArray(v) ? v.join(", ") : v ?? "").replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`;
    const lines = [[...cols.map((c) => c.label), "Last edited by", "Last edited"].map(q).join(","), ...rows.map((r) => [...cols.map((c) => r.data[c.k]), r.by, (r.updated || "").slice(0, 10)].map(q).join(","))];
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob(["﻿" + lines.join("\r\n")], { type: "text/csv" }));
    a.download = `${T.book.name.replace(/[^\w]+/g, "-")}-${O.SHEETS[sheet].name.replace(/[^\w]+/g, "-")}.csv`.toLowerCase(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  window.btpOfficeUI = { render };
  if (window.advHub && window.advHub.S.tab === "office" && window.advHub.S.mine) window.advHub.render();
})();
