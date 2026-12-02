// /school-add.js (Dec 2026): "Add your school's career fair / club / career center" for ANY US college.
//   btpSchoolAdd.open({ type: "fair"|"club"|"career", unitid?, school? })   opens the form (a <dialog>)
//   btpSchoolAdd.careerLink(unitid) → Promise<{url, label}|null>  the school's career center page (schools/career.json),
//                                      else its own website (schools/domains.json), never a guess at a deeper page
// Sends POST /api/discovery {action:"school_add"}; an owner checks it before it shows anywhere.
(() => {
  if (window.btpSchoolAdd) return;
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const J = {}; const getJ = (u) => (J[u] ||= fetch(u).then((r) => (r.ok ? r.json() : null)).catch(() => null));
  const css = `.sadd{border:0;border-radius:10px;padding:0;width:min(560px,94vw);max-height:92vh;color:#060A2C;font-family:inherit}
.sadd::backdrop{background:rgba(6,10,44,.55)}
.sadd form{padding:20px 22px;display:grid;gap:12px}
.sadd h2{margin:0;font-size:20px}.sadd p{margin:0;color:#55627A;font-size:14px;line-height:1.45}
.sadd .seg{display:flex;gap:6px;flex-wrap:wrap}.sadd .seg button{font:inherit;font-size:14px;border:1px solid #DCE2EC;background:#fff;border-radius:999px;padding:7px 12px;cursor:pointer;color:#060A2C}
.sadd .seg button[aria-pressed=true]{background:#060A2C;color:#fff;border-color:#060A2C}
.sadd label{display:grid;gap:4px;font-size:13px;font-weight:600}.sadd label span{font-weight:400;color:#55627A}
.sadd input,.sadd select,.sadd textarea{font:inherit;font-size:16px;border:1px solid #DCE2EC;border-radius:8px;padding:9px 10px;color:#060A2C;background:#fff;width:100%;box-sizing:border-box}
.sadd .two{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:10px}@media(max-width:520px){.sadd .two{grid-template-columns:minmax(0,1fr)}}
.sadd .acts{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}.sadd .acts button{font:inherit;font-weight:600;border-radius:999px;padding:9px 16px;cursor:pointer;border:1px solid #DCE2EC;background:#fff;color:#060A2C}
.sadd .acts .go{background:#4A7000;border-color:#4A7000;color:#fff}.sadd .err{color:#B42318;font-size:14px;min-height:1em}
.sadd .hp{position:absolute;left:-9999px}.sadd .ok{padding:22px;display:grid;gap:12px}`;
  let D = null, type = "fair", school = null;
  function build() {
    const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    D = document.createElement("dialog"); D.className = "sadd"; D.setAttribute("aria-labelledby", "saddT");
    document.body.appendChild(D);
    D.addEventListener("click", (e) => { if (e.target === D) D.close(); });
  }
  const KINDS = [["career", "All majors"], ["engineering", "Engineering"], ["business", "Business"], ["tech", "Tech & computing"], ["health", "Health"], ["education", "Education"], ["parttime", "Part-time & summer jobs"], ["grad", "Grad school"], ["other", "Other"]];
  const GROUPS = [["engineering", "Engineering & design teams"], ["vehicles", "Vehicles"], ["aero", "Aerospace & space"], ["energy", "Energy"], ["civil", "Civil & building"], ["business", "Business & finance"], ["tech", "Tech & cyber"], ["health", "Pre-health & health"], ["science", "Science & research"], ["law_policy", "Law & policy"], ["education", "Education"], ["arts_media", "Arts, media & communication"], ["other", "Other"]];
  const ROLES = [["student", "A student there"], ["club", "A club officer"], ["career_center", "Career center staff"], ["faculty", "Faculty or staff"], ["employer", "An employer"], ["other", "Other"]];
  const opt = (a, v) => a.map(([k, l]) => `<option value="${k}"${k === v ? " selected" : ""}>${esc(l)}</option>`).join("");
  function fields() {
    const today = new Date().toISOString().slice(0, 10);
    if (type === "fair") return `<label>Fair name<input name="name" maxlength="90" required placeholder="Spring Career &amp; Internship Fair"></label>
      <div class="two"><label>Date<input name="date" type="date" min="${today}" required></label><label>Last day <span>(if 2+ days)</span><input name="end" type="date" min="${today}"></label></div>
      <div class="two"><label>Time <span>(optional)</span><input name="time" maxlength="40" placeholder="11 am – 3 pm"></label><label>Where on campus <span>(optional)</span><input name="place" maxlength="90" placeholder="Student Center Ballroom"></label></div>
      <label>Who it's for<select name="kind">${opt(KINDS, "career")}</select></label>
      <label>Official link <span>(the school's own fair page is best, so students can check it)</span><input name="link" type="url" required placeholder="https://"></label>`;
    if (type === "club") return `<label>Club or team name<input name="name" maxlength="90" required placeholder="Formula SAE"></label>
      <label>What it does <span>(a sentence or two, in plain words)</span><textarea name="does" maxlength="300" rows="3" required></textarea></label>
      <label>Kind of club<select name="group">${opt(GROUPS, "engineering")}</select></label>
      <label>Official link <span>(the club's page on the school's site or club directory)</span><input name="link" type="url" required placeholder="https://"></label>`;
    return `<label>Career center page<input name="link" type="url" required placeholder="https://career.yourschool.edu"></label>`;
  }
  function render() {
    const t = { fair: "Add a career fair", club: "Add a club or design team", career: "Add your career center" }[type];
    D.innerHTML = `<form novalidate>
      <h2 id="saddT">${t}</h2>
      <p>We check every addition against the official link before it shows up. Students see it on Career Fair or Clubs, and employers see fairs on their side too.</p>
      <div class="seg" role="group" aria-label="What are you adding?">${[["fair", "Career fair"], ["club", "Club or team"], ["career", "Career center"]].map(([k, l]) => `<button type="button" data-t="${k}" aria-pressed="${k === type}">${l}</button>`).join("")}</div>
      <label>School<input name="school" required placeholder="Start typing your school" value="${esc(school?.label || "")}"></label>
      ${fields()}
      <div class="two"><label>You are<select name="role">${opt(ROLES, "student")}</select></label><label>Your email <span>(optional, only if we have a question)</span><input name="contact" type="email" maxlength="120"></label></div>
      <input class="hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="err" role="alert"></div>
      <div class="acts"><button type="button" data-x>Cancel</button><button class="go" type="submit">Send for review</button></div></form>`;
    const f = D.querySelector("form");
    if (window.btpPick) btpPick.attach(f.school, { load: btpPick.schools, max: 8, onPick: (it) => { school = it && it.id ? { id: it.id, label: it.label } : null; } });
    f.addEventListener("click", (e) => { const b = e.target.closest("[data-t]"); if (b) { type = b.dataset.t; render(); } if (e.target.closest("[data-x]")) D.close(); });
    f.addEventListener("submit", send);
  }
  async function send(e) {
    e.preventDefault();
    const f = e.target, err = f.querySelector(".err"), go = f.querySelector(".go");
    if (!school?.id) { err.textContent = "Pick your school from the list (US colleges)."; f.school.focus(); return; }
    const body = { action: "school_add", type, unitid: school.id };
    for (const el of f.elements) if (el.name && el.name !== "school") body[el.name] = el.value;
    go.disabled = true; err.textContent = "";
    try {
      const r = await fetch("/api/discovery", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { err.textContent = j.error || "Couldn't send that. Try again in a minute."; go.disabled = false; return; }
      D.innerHTML = `<div class="ok"><h2>Thanks, we got it</h2><p>We'll check it against the official link, usually within a day. Once it's approved it shows up for everyone at ${esc(school.label)}.</p><div class="acts"><button type="button" data-again>Add another</button><button type="button" class="go" data-x>Done</button></div></div>`;
      D.querySelector("[data-x]").onclick = () => D.close();
      D.querySelector("[data-again]").onclick = () => render();
    } catch { err.textContent = "Couldn't send that. Check your connection."; go.disabled = false; }
  }
  async function open(o = {}) {
    if (!D) build();
    type = ["fair", "club", "career"].includes(o.type) ? o.type : "fair";
    school = o.unitid ? { id: +o.unitid, label: o.school || "" } : null;
    if (school && !school.label) { const us = await getJ("/schools/index.json"); const s = (us || []).find((x) => x[0] === school.id); school.label = s ? s[1] : ""; }
    render(); D.showModal(); (D.querySelector("[name=name]") || D.querySelector("[name=link]")).focus();
  }
  async function careerLink(unitid) {
    unitid = +unitid; if (!unitid) return null;
    const c = (await getJ("/schools/career.json")) || {};
    if (c[unitid]?.url) return { url: c[unitid].url, label: "career center", official: true };
    const d = (await getJ("/schools/domains.json")) || {};
    return d[unitid] ? { url: `https://${String(d[unitid]).replace(/^https?:\/\//, "")}`, label: "website", official: false } : null;
  }
  window.btpSchoolAdd = { open, careerLink };
})();
