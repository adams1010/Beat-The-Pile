// /invite-co.js (Dec 9 2026, owner: "add a way to invite companies to make an account on Beat the Pile").
//   btpInviteCo.open({ company: "Acme", id: "<company_candidates id>" })   → the invite dialog
//   <button data-invite-co="Acme" data-invite-id="acme-com">            → any such button opens it (delegated click)
// The inviter sends it THEMSELVES (their own email app, text, or a copied link): Beat the Pile never emails a company
// for someone. The link = /business/claim/?c=<id>&from=<their @handle> (or ?name=<company> when we don't track it),
// so the company sees who invited them + the live interest numbers, and setup remembers the inviter (employers
// profile.invitedBy, lib/employer.js). "N companies joined from your invites" = POST /api/me {action:"co_invite_stats"}.
(function () {
  if (window.btpInviteCo) return;
  const SITE = "https://www.beatthepile.com";
  const esc = (t) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const CSS = `
  .bic{border:0;border-radius:12px;padding:0;width:min(540px,calc(100vw - 20px));max-height:calc(100vh - 20px);color:#060A2C;font-family:inherit}
  .bic::backdrop{background:rgba(6,10,44,.55)}
  .bic .hd{background:#060A2C;color:#fff;padding:18px 20px}.bic .hd p{margin:0 0 2px;color:#B0F701;font-weight:600;font-size:13.5px}
  .bic .hd h2{margin:0;font-size:21px;color:#fff;overflow-wrap:anywhere}
  .bic .bd{padding:16px 20px 20px}
  .bic label{display:block;font-weight:600;font-size:14px;margin:12px 0 5px}.bic label:first-child{margin-top:0}
  .bic input,.bic textarea{width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px 12px;border:1px solid #C9D2E3;border-radius:8px;min-width:0;color:#060A2C;background:#fff}
  .bic textarea{min-height:150px;resize:vertical;line-height:1.45;font-size:15px}
  .bic .acts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin-top:14px}
  .bic .b{display:inline-flex;align-items:center;justify-content:center;gap:6px;font:inherit;font-weight:600;font-size:15px;border-radius:8px;padding:11px 10px;border:1px solid #C9D2E3;background:#fff;color:#060A2C;cursor:pointer;text-decoration:none;text-align:center}
  .bic .b.pri{background:#4A7000;border-color:#4A7000;color:#fff}
  .bic .lk{display:flex;gap:8px;align-items:center;margin-top:12px;padding:9px 12px;background:#F4F6FA;border-radius:8px;font-size:13px;color:#2B3850;overflow-wrap:anywhere}
  .bic .lk span{min-width:0;flex:1}
  .bic .nt{font-size:13px;color:#55627A;margin:12px 0 0}
  .bic .st{margin:12px 0 0;padding:10px 12px;border:1px solid #DDF3A8;background:#F2FADF;border-radius:8px;font-size:14px;color:#2F4A00}
  .bic .x{float:right;background:none;border:0;color:#fff;font:inherit;font-size:14px;text-decoration:underline;cursor:pointer;margin:-2px 0 0 10px}
  .bic .msg{font-size:13.5px;color:#4A7000;font-weight:600;min-height:1em;margin:8px 0 0}
  @media (max-width:420px){.bic .acts{grid-template-columns:minmax(0,1fr)}}`;
  let ME = undefined, NAMES = null;
  async function token(){ try { return await window.Clerk?.session?.getToken(); } catch { return null; } }
  async function me(){
    if (ME !== undefined) return ME;
    const t = await token(); if (!t) return (ME = null);
    try { const r = await fetch("/api/me", { headers: { Authorization: "Bearer " + t } }); const j = r.ok ? await r.json() : null;
      ME = j ? { handle: j.handle || null, isPublic: j.profilePublic === true, name: j.profile?.name || "", school: j.profile?.schoolShort || j.profile?.school || "", major: j.profile?.major || "",
        staff: !!j.profile?.staffVerified, role: (() => { try { return localStorage.getItem("btp_role") || ""; } catch { return ""; } })() } : null; }
    catch { ME = null; }
    return ME;
  }
  async function idFor(name){
    const n = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); if (!n) return "";
    try { NAMES ||= (await (await fetch("/api/listings?names=1")).json()).companies || []; } catch { return ""; }
    const hit = NAMES.find((c) => String(c.company).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === n); return hit ? hit.id : "";
  }
  const linkOf = (company, id, m) => {
    const q = new URLSearchParams(); if (id) q.set("c", id); else q.set("name", company);
    if (m && m.handle) q.set("from", m.handle);
    return `${SITE}/business/claim/?${q}`;
  };
  function message(company, link, m){
    const co = company || "your company";
    if (m && m.staff) return `Hi,\n\nI work in career services at ${m.school || "our school"}, and our students use Beat the Pile to find internships and plan their career fair routes. ${co} could set up a verified company page there: students share their resumes at your booth with one scan, and every lead goes into your ATS.\n\nHere's where to start (it shows what our students already see about ${co}):\n${link}\n\nThanks,\n${m.name || ""}`.trim();
    if (m && m.role === "employer") return `Hi,\n\nWe use Beat the Pile to meet students at career fairs: they share their resumes at our booth with one scan and the leads land in our ATS. I think ${co} would get a lot out of it too.\n\nYou can set up your company page here:\n${link}\n\nBest,\n${m.name || ""}`.trim();
    const who = m && m.name ? `I'm ${m.name}${m.major ? `, a ${m.major} student` : ", a student"}${m.school ? ` at ${m.school}` : ""}` : "I'm a student";
    return `Hi,\n\n${who}, and I'm interested in ${co}. I use Beat the Pile to find internships and plan career fairs. If ${co} sets up a company page there, students like me can follow your openings and share our resumes at your booth in one scan.\n\nIt takes a few minutes, and it shows what students already see about ${co}:\n${link}\n\nThank you,\n${m && m.name ? m.name : ""}`.trim();
  }
  async function stats(){
    const t = await token(); if (!t) return null;
    try { const r = await fetch("/api/me", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + t }, body: JSON.stringify({ action: "co_invite_stats" }) }); return r.ok ? await r.json() : null; } catch { return null; }
  }
  async function open(o = {}){
    if (!document.getElementById("bicCss")) { const s = document.createElement("style"); s.id = "bicCss"; s.textContent = CSS; document.head.appendChild(s); }
    let d = document.getElementById("bicDlg");
    if (!d) { d = document.createElement("dialog"); d.id = "bicDlg"; d.className = "bic"; d.setAttribute("aria-labelledby", "bicT"); document.body.appendChild(d); }
    const m = await me();
    let company = String(o.company || "").slice(0, 100), id = o.id || "";
    d.innerHTML = `<div class="hd"><button type="button" class="x" data-x>Close</button><p>Invite a company</p><h2 id="bicT">${company ? `Invite <span data-noi18n>${esc(company)}</span> to Beat the Pile` : "Invite a company to Beat the Pile"}</h2></div>
      <div class="bd"><label for="bicCo">Company</label><input id="bicCo" data-pick="company" autocomplete="off" placeholder="Company name" value="${esc(company)}">
      <label for="bicTo">Send to <span style="font-weight:400;color:#55627A">(a recruiter or anyone in HR, optional)</span></label><input id="bicTo" type="email" inputmode="email" autocomplete="off" placeholder="name@company.com">
      <label for="bicMsg">Message</label><textarea id="bicMsg"></textarea>
      <div class="acts"><a class="b pri" id="bicMail" href="#">Email it</a><button type="button" class="b" id="bicShare">Text or share</button><button type="button" class="b" id="bicCopy">Copy link</button></div>
      <p class="msg" id="bicOk" role="status"></p>
      <div class="lk"><span id="bicLink" data-noi18n></span></div>
      <p class="nt">It goes from your own email or phone. Beat the Pile never contacts a company for you.${m && !m.handle ? " Add a profile link name on your profile to get credit when they join." : ""}</p>
      <div id="bicSt"></div></div>`;
    const paint = () => { const link = linkOf(company, id, m); d.querySelector("#bicLink").textContent = link.replace("https://", ""); d.querySelector("#bicMsg").value = message(company, link, m); return link; };
    paint();
    const co = d.querySelector("#bicCo");
    const changed = async () => { const v = co.value.trim().slice(0, 100); if (v === company) return; company = v; id = await idFor(v);
      d.querySelector("#bicT").innerHTML = company ? `Invite <span data-noi18n>${esc(company)}</span> to Beat the Pile` : "Invite a company to Beat the Pile"; paint(); };
    co.addEventListener("change", changed); co.addEventListener("blur", () => setTimeout(changed, 150));
    const ok = (t) => { d.querySelector("#bicOk").textContent = t; };
    const subject = () => `${company || "Your company"} on Beat the Pile`;
    d.querySelector("#bicMail").onclick = (e) => { e.preventDefault(); if (!company) { ok("Add the company's name first."); return co.focus(); }
      location.href = `mailto:${encodeURIComponent(d.querySelector("#bicTo").value.trim())}?subject=${encodeURIComponent(subject())}&body=${encodeURIComponent(d.querySelector("#bicMsg").value)}`; ok("Opening your email app…"); };
    d.querySelector("#bicShare").onclick = async () => { if (!company) { ok("Add the company's name first."); return co.focus(); }
      const text = d.querySelector("#bicMsg").value;
      if (navigator.share) { try { await navigator.share({ title: subject(), text }); ok("Shared."); } catch {} return; }
      location.href = `sms:?&body=${encodeURIComponent(text)}`; };
    d.querySelector("#bicCopy").onclick = async () => { const link = linkOf(company, id, m); try { await navigator.clipboard.writeText(link); ok("Link copied."); } catch { ok(link); } };
    d.querySelectorAll("[data-x]").forEach((b) => b.onclick = () => d.close());
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
    if (!d.open) d.showModal();
    if (!id && company) { id = await idFor(company); paint(); }
    const st = await stats();
    if (st && st.joined) d.querySelector("#bicSt").innerHTML = `<p class="st">${st.joined} ${st.joined === 1 ? "company" : "companies"} set up a page from your invites${st.live.length ? `: <span data-noi18n>${st.live.map(esc).join(", ")}</span>` : ""}.</p>`;
  }
  document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-invite-co]"); if (!b) return; e.preventDefault(); open({ company: b.dataset.inviteCo || "", id: b.dataset.inviteId || "" }); });
  window.btpInviteCo = { open, message, linkOf };
})();
