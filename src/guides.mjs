// src/guides.mjs (Dec 9 2026): the words of every /guides/ page. scripts/build-seo.mjs turns these into static HTML
// (real text for search engines and AI assistants that don't run JavaScript) and fills in the live numbers from
// pulse/data.json and pay/stats.json, so the data bots keep them fresh every run.
//
// Rules for anything written here (CLAUDE.md non-negotiables + Google's helpful-content guidance):
//   - Every number is either D.* (our own live data, dated on the page) or has a source in `sources`.
//   - Be fair to other sites. Say what they do well. Never claim what they lack unless their own pages say so.
//   - Say where Beat the Pile is the wrong pick. We make Beat the Pile, and every page says that.
//   - Advice is labeled "Our advice". No em dashes, no "not X, it's Y", no hype words.
// After editing: node scripts/build-seo.mjs (tests/guides-test.mjs fails when the built pages are stale).

export const UPDATED = "2026-12-09"; // bump when the words change (dateModified); the numbers carry their own date

export const SOURCES = {
  handshakeUmassd: { name: "UMass Dartmouth Career Center: Handshake", url: "https://www.umassd.edu/career/handshake/" },
  handshakeUvm: { name: "University of Vermont Career Center: Handshake for employers", url: "https://www.uvm.edu/career/handshake-employers" },
  handshake: { name: "Handshake", url: "https://joinhandshake.com/" },
  linkedinJobs: { name: "LinkedIn Jobs", url: "https://www.linkedin.com/jobs/" },
  linkedinPremium: { name: "LinkedIn Premium", url: "https://premium.linkedin.com/" },
  indeedFaq: { name: "Indeed: employer FAQ (free and Sponsored Jobs)", url: "https://www.indeed.com/hire/faq" },
  indeedSponsor: { name: "Indeed: free vs Sponsored Jobs", url: "https://au.indeed.com/hire/resources/howtohub/free-vs-sponsored-jobs-on-indeed" },
  naceConversion: { name: "NACE: intern conversion rate hits highest mark in five years (2026 Internship & Co-op Report)", url: "https://naceweb.org/talent-acquisition/internships/intern-conversion-rate-hits-highest-mark-in-five-years" },
  ghostGreenhouse: { name: "Entrepreneur: hiring platform finds around 20% of its postings were ghost jobs (Greenhouse data)", url: "https://www.entrepreneur.com/business-news/ghost-job-listings-on-the-rise-how-to-spot-avoid-experts/485494" },
  ghostResumeBuilder: { name: "Resume Builder: survey of 649 hiring managers on fake job listings (2024)", url: "https://www.resumebuilder.com/ghost-jobs/" },
  ftcJobScams: { name: "FTC: job scams", url: "https://consumer.ftc.gov/articles/job-scams" },
  usajobsStudents: { name: "USAJOBS: students and recent graduates (Pathways)", url: "https://www.usajobs.gov/help/working-in-government/unique-hiring-paths/students/" },
  btpReport: { name: "Beat the Pile Internship Market Report (live data)", url: "https://www.beatthepile.com/report/" },
};

/** Every guide. body/answer get D (live numbers) and the helpers from build-seo.mjs. */
export const GUIDES = [
  {
    slug: "best-internship-websites",
    title: "Best internship websites for college students in 2027",
    short: "Best internship websites",
    description: "The best internship websites for college students in 2027, compared: Handshake, LinkedIn, Indeed, company career pages and Beat the Pile. What each one is good at and when to use it.",
    answer: (D, h) => `<p>Most students land internships by using two or three sites together. <b>Handshake</b> is the place for your own school's recruiting and career fairs. <b>LinkedIn</b> is best for networking and finding people at a company. <b>Indeed</b> covers the widest mix of jobs. <b>Beat the Pile</b> reads internships straight from company career pages (${h.n(D.interns)} open internships as of ${D.at}, from ${h.cos(D)}), so you see new postings early and skip reposts. Start with your school's Handshake, then add one site that reads employers directly.</p>`,
    body: (D, h) => `
<h2>The short list</h2>
<div class="wrap"><table>
<thead><tr><th>Site</th><th>Best for</th><th>Where listings come from</th><th>Cost to students</th></tr></thead>
<tbody>
<tr><td><b>Handshake</b></td><td>Your school's recruiting, career fairs, on-campus interviews</td><td>Employers post to schools they recruit at</td><td>Free through your school</td></tr>
<tr><td><b>LinkedIn</b></td><td>Networking, researching people and companies</td><td>Employers post, plus some listings pulled from elsewhere</td><td>Free; Premium is paid</td></tr>
<tr><td><b>Indeed</b></td><td>The widest range of jobs, especially hourly and local</td><td>Employer posts plus listings gathered from across the web</td><td>Free</td></tr>
<tr><td><b>Beat the Pile</b></td><td>New internships straight from company career pages, every major</td><td>Read directly from each company's own job board</td><td>Free, every student feature</td></tr>
<tr><td><b>Company career pages</b></td><td>The companies you already know you want</td><td>The employer itself</td><td>Free</td></tr>
<tr><td><b>USAJOBS (Pathways)</b></td><td>Federal government internships</td><td>Federal agencies</td><td>Free</td></tr>
</tbody></table></div>

<h2>Handshake</h2>
<p>If your school uses Handshake, it is the first place to look. Career centers use it to run career fairs, info sessions and on-campus interviews, and employers who post there are usually recruiting at your school on purpose. Access normally comes through your school account and it is free for students (see the career center pages linked below). The limit: you only see companies that chose to post to your school.</p>

<h2>LinkedIn</h2>
<p>LinkedIn is the strongest tool for the people side of a search: finding alumni at a company, messaging a recruiter, and showing a profile employers can look up. Its job search is large and works for internships too. A basic account is free; Premium is a paid upgrade.</p>

<h2>Indeed</h2>
<p>Indeed is a search engine for jobs. Besides direct posts, it gathers listings from many sources across the web, including company career sites and staffing agencies, according to Indeed's own employer FAQ. Employers can also pay for Sponsored Jobs, which get premium placement in search results. It is excellent for part-time and local work; for internships you will filter through more noise.</p>

<h2>Beat the Pile</h2>
<p>We make Beat the Pile, so weigh this section with that in mind. Beat the Pile reads each company's own job board (Workday, Greenhouse, Lever, iCIMS, Ashby, SmartRecruiters and more) and only shows a board after proving it belongs to that company. A link checker hides listings that stop working, and each card separates the date the employer posted from the date our robot first saw it. As of ${D.at} that is ${h.n(D.interns)} open internships from ${h.cos(D)}, with ${h.n(D.newInterns)} new internships first seen in the past week. It also has Career Fair Mode, an application tracker and interview practice. Every student feature is free.</p>
<p><b>When it is the wrong pick:</b> roles posted only to your school's Handshake, federal jobs on some government systems, and companies whose job systems we cannot read yet will not show up. It is also newer and smaller than the sites above.</p>

<h2>How to use them together</h2>
<p class="tag">Our advice</p>
<ol>
<li>Turn on Handshake through your career center and register for your school's fairs.</li>
<li>Pick one site that reads company career pages directly (Beat the Pile, or the career pages themselves) and check it twice a week for new postings.</li>
<li>Use LinkedIn to find one person at each company you apply to.</li>
<li>Track every application in one place so follow-ups don't slip.</li>
</ol>`,
    faqs: [
      ["What is the best website to find an internship?", "There isn't one site with every internship. Handshake is best for your own school's recruiting, LinkedIn for networking, and a site that reads company career pages directly, like Beat the Pile, for seeing new postings early. Most students who land offers use two or three together."],
      ["Are internship websites free for students?", "Handshake, Indeed, the basic LinkedIn account and Beat the Pile are all free for students. LinkedIn Premium is the main paid option."],
      ["Is Handshake better than LinkedIn for internships?", "They do different jobs. Handshake shows employers recruiting at your school and runs your career fairs. LinkedIn is better for finding people and researching companies. Use both."],
    ],
    sources: ["handshakeUmassd", "handshakeUvm", "linkedinPremium", "indeedFaq", "usajobsStudents", "btpReport"],
    related: ["beat-the-pile-vs-handshake", "free-internship-websites", "internships-from-company-career-pages", "find-internships-early"],
  },
  {
    slug: "beat-the-pile-vs-handshake",
    title: "Beat the Pile vs Handshake: which should you use for internships?",
    short: "Beat the Pile vs Handshake",
    description: "An honest comparison of Beat the Pile and Handshake for finding internships: where listings come from, what each is best at, and why most students should use both.",
    answer: (D, h) => `<p>Use both. <b>Handshake</b> is your school's recruiting system: career fairs, info sessions and employers who chose to recruit at your school. <b>Beat the Pile</b> reads internships straight from company career pages (${h.n(D.interns)} open as of ${D.at}), including companies that never post to your school's Handshake. Handshake shows who is coming to your campus; Beat the Pile shows who is hiring anywhere.</p>`,
    body: (D, h) => `
<p class="small">We make Beat the Pile. We've tried to describe Handshake only with what its partner schools publish about it.</p>
<h2>Side by side</h2>
<div class="wrap"><table>
<thead><tr><th></th><th>Handshake</th><th>Beat the Pile</th></tr></thead>
<tbody>
<tr><td>Where jobs come from</td><td>Employers post to the schools they recruit at</td><td>Read from each company's own job board (${h.n(D.boards)} companies with open jobs)</td></tr>
<tr><td>Who can use it</td><td>Students, usually through their school's account</td><td>Any student, any school</td></tr>
<tr><td>Career fairs</td><td>Where many schools run registration and schedules</td><td>Career Fair Mode: company lists, a walking route, QR resume, notes and follow-ups</td></tr>
<tr><td>On-campus interviews</td><td>Yes, run by your career center</td><td>No</td></tr>
<tr><td>Posting dates</td><td>The employer's posting</td><td>Shows the employer's date and the date our robot first saw it, separately</td></tr>
<tr><td>Cost to students</td><td>Free</td><td>Free</td></tr>
</tbody></table></div>

<h2>When Handshake is the better pick</h2>
<ul>
<li>An employer is recruiting at your school specifically and wants applications through your career center.</li>
<li>You need to register for a career fair, info session or on-campus interview.</li>
<li>You want to book time with a career advisor.</li>
</ul>

<h2>When Beat the Pile adds something</h2>
<ul>
<li>You want companies that don't post to your school. Most employers post every internship on their own career page; far fewer post to every school's Handshake.</li>
<li>You want to apply early. Our robots re-read company boards through the day, so new roles show up soon after the company posts them.</li>
<li>You are in a major that Handshake searches under-serve at your school. Beat the Pile sorts every internship into areas from civil engineering to healthcare to marketing.</li>
<li>You want a plan for the fair itself: which booths to hit, in walking order, with a brief on each company.</li>
</ul>

<h2>Can I use them together?</h2>
<p>Yes, and we built Beat the Pile assuming you would. Register for fairs on Handshake, then open the same fair in Beat the Pile's Career Fair Mode to plan your route and keep notes. Apply on the employer's own site either way.</p>`,
    faqs: [
      ["Is Beat the Pile a Handshake alternative?", "It works best alongside Handshake. Handshake runs your school's recruiting and fairs; Beat the Pile reads internships straight from company career pages, including companies that never post to your school."],
      ["Do I need a school account to use Beat the Pile?", "No. Any student can search internships without an account. An account saves jobs, tracks applications and syncs Career Fair Mode across devices."],
      ["Does Beat the Pile show Handshake jobs?", "No. We only show listings read from a company's own job board. Jobs posted only to Handshake stay on Handshake."],
    ],
    sources: ["handshakeUmassd", "handshakeUvm", "handshake"],
    related: ["handshake-alternatives", "best-internship-websites", "internships-from-company-career-pages"],
  },
  {
    slug: "beat-the-pile-vs-linkedin",
    title: "Beat the Pile vs LinkedIn for finding internships",
    short: "Beat the Pile vs LinkedIn",
    description: "Beat the Pile and LinkedIn compared for internship searches: where the listings come from, networking, cost and when to use each one.",
    answer: (D, h) => `<p>LinkedIn is the better tool for <b>people</b>: finding alumni, messaging recruiters, and keeping a profile employers look up. Beat the Pile is built for <b>finding internships</b>: it reads ${h.n(D.interns)} open internships straight from company career pages (as of ${D.at}), sorted by major, with posting dates you can trust. Use LinkedIn to get a referral, and Beat the Pile to find the roles worth asking about.</p>`,
    body: (D, h) => `
<p class="small">We make Beat the Pile. LinkedIn details below come from LinkedIn's own pages.</p>
<h2>Side by side</h2>
<div class="wrap"><table>
<thead><tr><th></th><th>LinkedIn</th><th>Beat the Pile</th></tr></thead>
<tbody>
<tr><td>Main job</td><td>Professional network with a jobs section</td><td>Internship and first-job search for students</td></tr>
<tr><td>Where jobs come from</td><td>Employers post, and some listings come from other sites</td><td>Each company's own job board, proven to belong to that company</td></tr>
<tr><td>Networking</td><td>The best there is</td><td>Orbit: classmates, students who interned at companies you follow</td></tr>
<tr><td>Student-only filters</td><td>General job filters</td><td>Internships, co-ops, entry-level and shadowing; every major; season (Summer 2027 and more)</td></tr>
<tr><td>Cost</td><td>Free; Premium is paid</td><td>Free, every student feature</td></tr>
</tbody></table></div>

<h2>Where LinkedIn wins</h2>
<ul><li>Finding a person at the company and asking for a referral.</li><li>Showing recruiters a profile they will actually search.</li><li>Following companies and people for news.</li></ul>

<h2>Where Beat the Pile wins</h2>
<ul><li>Internship-only results with no senior roles mixed in.</li><li>Every listing links to the employer's own application page.</li><li>A link checker hides postings that stop working, and cards show when our robot first saw the job.</li><li>Career Fair Mode, a tracker and interview practice in the same place.</li></ul>

<h2>A routine that uses both</h2>
<p class="tag">Our advice</p>
<ol><li>Find a role on Beat the Pile that is less than a week old.</li><li>Look up the team or a recent intern on LinkedIn and send a short note.</li><li>Apply on the company's site the same day, then log it in your tracker.</li></ol>`,
    faqs: [
      ["Is LinkedIn good for finding internships?", "Yes, especially for networking and big employers. Many students pair it with a search that reads company career pages directly so they also see smaller and newer postings."],
      ["Do I need LinkedIn Premium to find an internship?", "No. Job search and messaging your connections work on a free account. Beat the Pile is free for every student feature too."],
    ],
    sources: ["linkedinJobs", "linkedinPremium"],
    related: ["linkedin-alternatives-for-internships", "best-internship-websites", "find-internships-early"],
  },
  {
    slug: "beat-the-pile-vs-indeed",
    title: "Beat the Pile vs Indeed for internships",
    short: "Beat the Pile vs Indeed",
    description: "Beat the Pile and Indeed compared for students: where the listings come from, sponsored jobs, internship filters and when each one is the better pick.",
    answer: (D, h) => `<p>Indeed is the bigger general job search engine and is great for part-time and local work. Beat the Pile is narrower on purpose: it reads internships and first jobs straight from company career pages, proves each board belongs to the company, and keeps paid placement out of the search results. For internships specifically, Beat the Pile is faster to scan; for hourly jobs near you, Indeed covers more.</p>`,
    body: (D, h) => `
<p class="small">We make Beat the Pile. Indeed details come from Indeed's own employer help pages.</p>
<h2>Side by side</h2>
<div class="wrap"><table>
<thead><tr><th></th><th>Indeed</th><th>Beat the Pile</th></tr></thead>
<tbody>
<tr><td>Where jobs come from</td><td>Employer posts plus listings gathered from job boards, career sites, staffing agencies and more</td><td>Each company's own job board only</td></tr>
<tr><td>Paid placement</td><td>Sponsored Jobs get premium placement in results</td><td>No paid placement in job search</td></tr>
<tr><td>Staffing agency posts</td><td>Included</td><td>Left out</td></tr>
<tr><td>Focus</td><td>Every kind of job</td><td>Internships first, then entry-level, part-time and shadowing</td></tr>
<tr><td>Cost to students</td><td>Free</td><td>Free</td></tr>
</tbody></table></div>

<h2>Why the source matters for internships</h2>
<p>When a listing comes from several places, the same role can show up more than once, under a recruiter's name, or after the employer has closed it. Reading the employer's own board means one listing per role, the employer's real title and the real application link. It also means we miss jobs that exist only on other boards, which is the trade-off.</p>

<h2>When to pick Indeed</h2>
<ul><li>Part-time, seasonal or hourly work near you.</li><li>Employers that only post through job boards.</li><li>Company reviews and salary reports from workers.</li></ul>
<h2>When to pick Beat the Pile</h2>
<ul><li>Internships and co-ops for a specific major or season.</li><li>Seeing what opened this week at companies you follow.</li><li>Planning a career fair route and tracking applications.</li></ul>`,
    faqs: [
      ["Does Indeed have internships?", "Yes. Indeed lists internships alongside every other job type, so you'll filter more. Sponsored listings appear with premium placement."],
      ["Are Beat the Pile listings sponsored?", "No. Employers can't pay to move a listing up in Beat the Pile's job search. Companies can buy placement on career fair pages, which is labeled as sponsored there."],
    ],
    sources: ["indeedFaq", "indeedSponsor"],
    related: ["avoid-ghost-jobs", "best-internship-websites", "free-internship-websites"],
  },
  {
    slug: "handshake-alternatives",
    title: "Best Handshake alternatives for finding internships",
    short: "Handshake alternatives",
    description: "Good alternatives and add-ons to Handshake for internship searches: company career pages, Beat the Pile, LinkedIn, Indeed, USAJOBS and professional societies.",
    answer: (D, h) => `<p>The best Handshake alternatives are the places companies post <b>outside</b> your school: their own career pages, sites that read those pages for you (like Beat the Pile, ${h.n(D.interns)} internships as of ${D.at}, from ${h.cos(D)}), LinkedIn, Indeed, USAJOBS for federal roles, and your professional society's job board. Keep Handshake for your school's fairs; add one or two of these to see everyone else.</p>`,
    body: (D, h) => `
<h2>Why look beyond Handshake</h2>
<p>Handshake shows employers who chose to recruit at your school. Many companies, especially smaller firms and those far from campus, post internships only on their own career page. If your school is small, or your major is outside the usual recruiting pipeline, that gap is large.</p>
<h2>The options</h2>
<div class="wrap"><table>
<thead><tr><th>Option</th><th>Good for</th><th>Watch out for</th></tr></thead>
<tbody>
<tr><td>Company career pages</td><td>Your dream companies</td><td>You have to check each one yourself</td></tr>
<tr><td>Beat the Pile</td><td>Reading thousands of career pages at once, sorted by major and season</td><td>Newer site; some job systems aren't readable yet (we made it, for full disclosure)</td></tr>
<tr><td>LinkedIn</td><td>Networking and referrals</td><td>Lots of non-internship results</td></tr>
<tr><td>Indeed</td><td>Breadth, hourly and local jobs</td><td>Sponsored results and reposts</td></tr>
<tr><td>USAJOBS Pathways</td><td>Federal internships</td><td>Long applications and timelines</td></tr>
<tr><td>Professional societies (ASME, ASCE, IEEE, SHRM and others)</td><td>Field-specific roles and scholarships</td><td>Smaller lists, some need membership</td></tr>
</tbody></table></div>
<p>See internships by major: ${h.areaLinks(D, ["mechanical", "civil", "software", "finance", "marketing", "science_health"])}.</p>`,
    faqs: [
      ["What can I use instead of Handshake?", "Company career pages, a site that reads them for you like Beat the Pile, LinkedIn, Indeed, USAJOBS for federal roles, and professional society job boards. Most students keep Handshake for their school's fairs and add one or two of these."],
      ["Is there a Handshake alternative if my school doesn't use it?", "Yes. Beat the Pile works for any student at any school and doesn't need a school account. LinkedIn and Indeed are open to everyone too."],
    ],
    sources: ["handshakeUmassd", "usajobsStudents"],
    related: ["beat-the-pile-vs-handshake", "internships-from-company-career-pages", "internship-websites-by-major"],
  },
  {
    slug: "linkedin-alternatives-for-internships",
    title: "Best LinkedIn alternatives for internships",
    short: "LinkedIn alternatives",
    description: "Where to find internships besides LinkedIn: Handshake, company career pages, Beat the Pile, Indeed and field-specific boards, with what each is best at.",
    answer: (D, h) => `<p>For internship <b>listings</b>, the best LinkedIn alternatives are Handshake (your school's recruiting), Beat the Pile (internships read straight from company career pages, free), company career pages themselves and Indeed. For <b>networking</b>, nothing replaces LinkedIn, but alumni directories, professional societies and career fairs come close.</p>`,
    body: (D, h) => `
<h2>Why students look past LinkedIn</h2>
<p>LinkedIn's search mixes internships with every level of job, and its strength is people, not postings. If you mostly want a clean list of internships for your major, a student-focused search is faster.</p>
<h2>Alternatives by what you need</h2>
<ul>
<li><b>A clean internship list:</b> Beat the Pile (filter by major, state, season and job type) or Handshake.</li>
<li><b>Companies near you:</b> Beat the Pile's Near search, or Indeed for hourly work.</li>
<li><b>People to talk to:</b> your school's alumni directory, professional society chapters, and career fairs.</li>
<li><b>Federal roles:</b> USAJOBS Pathways.</li>
</ul>
<p>Browse by state: ${h.stateLinks(["texas", "california", "virginia", "new-york", "pennsylvania", "north-carolina"])}.</p>`,
    faqs: [["What is better than LinkedIn for internships?", "For listings, a student-focused search like Handshake or Beat the Pile is usually faster than LinkedIn because it only shows internships and early-career roles. For networking, LinkedIn is still the best tool."]],
    sources: ["linkedinJobs", "usajobsStudents"],
    related: ["beat-the-pile-vs-linkedin", "best-internship-websites", "internships-with-no-experience"],
  },
  {
    slug: "free-internship-websites",
    title: "Best free internship search websites",
    short: "Free internship websites",
    description: "Free internship websites for college students that don't charge to search or apply: Handshake, Beat the Pile, LinkedIn, Indeed, USAJOBS and company career pages.",
    answer: (D, h) => `<p>You never need to pay to find an internship. Handshake (through your school), Beat the Pile, LinkedIn's free account, Indeed, USAJOBS and company career pages are all free to search and apply. Beat the Pile keeps every student feature free, including Career Fair Mode, the tracker and interview practice.</p>`,
    body: (D, h) => `
<h2>Free options</h2>
<div class="wrap"><table>
<thead><tr><th>Site</th><th>What's free</th><th>Paid extras</th></tr></thead>
<tbody>
<tr><td>Beat the Pile</td><td>Search, alerts, tracker, Career Fair Mode, interview practice</td><td>None for students</td></tr>
<tr><td>Handshake</td><td>Everything students use, through your school</td><td>None for students</td></tr>
<tr><td>LinkedIn</td><td>Profile, job search, messaging connections</td><td>Premium</td></tr>
<tr><td>Indeed</td><td>Search and apply</td><td>None needed to apply</td></tr>
<tr><td>USAJOBS</td><td>Federal job search and applications</td><td>None</td></tr>
</tbody></table></div>
<h2>Red flags</h2>
<p>A real employer never asks you to pay to apply, to buy equipment up front, or to deposit a check for them. The FTC lists these as signs of a job scam. Read our <a href="/safety/">safe job search</a> page.</p>`,
    faqs: [
      ["Do I have to pay for an internship website?", "No. Handshake, Beat the Pile, Indeed, USAJOBS and LinkedIn's free account all let students search and apply at no cost."],
      ["Is Beat the Pile free?", "Yes. Every student feature is free. Beat the Pile makes money from employers buying placement on career fair pages, never from students."],
    ],
    sources: ["ftcJobScams", "usajobsStudents", "linkedinPremium"],
    related: ["best-internship-websites", "avoid-ghost-jobs", "internships-with-no-experience"],
  },
  {
    slug: "engineering-internship-websites",
    title: "Best websites for engineering internships",
    short: "Engineering internship websites",
    description: "Where to find engineering internships: live counts by discipline (mechanical, civil, electrical, software and more), the sites that list them and how to stand out.",
    answer: (D, h) => `<p>For engineering internships, combine Handshake (your school's engineering fairs), your professional society's board (ASME, ASCE, IEEE and others) and a search that reads company career pages directly. On Beat the Pile right now (${D.at}) there are ${h.n(h.sum(D, ["mechanical", "civil", "electrical", "chemical", "industrial", "engineering"]))} open engineering internships, plus ${h.n(D.area("software").n)} in software.</p>`,
    body: (D, h) => `
<h2>Open engineering internships by discipline</h2>
<p class="small">Live on Beat the Pile as of ${D.at}. Each links to the full, current list.</p>
${h.areaTable(D, ["civil", "engineering", "industrial", "mechanical", "electrical", "software", "chemical", "data"])}
<h2>Who is adding the most right now</h2>
<p>Companies with the most new internships first seen this week: ${h.companyList(D, 8)}. A burst like this usually means a company just opened its summer season.</p>
<h2>How engineering students stand out</h2>
<p class="tag">Our advice</p>
<ul><li>Put design team and project work before coursework on your resume, with a number in each bullet.</li><li>Apply within the first week a role is posted.</li><li>At fairs, plan your booths in walking order and bring the role you want from each company's site.</li></ul>`,
    faqs: [
      ["Where can I find engineering internships?", "Your school's Handshake and engineering career fairs, professional society job boards, and searches that read company career pages directly, like Beat the Pile, which lists engineering internships by discipline."],
      ["When do engineering internships open?", "Many large engineering employers open summer roles in the fall before, around career fair season, and smaller firms keep posting into spring. Check our live report for what opened this week."],
    ],
    sources: ["btpReport"],
    related: ["internship-websites-by-major", "when-to-apply-for-summer-internships", "find-internships-early"],
  },
  {
    slug: "find-internships-early",
    title: "How to find internships before everyone else",
    short: "Find internships early",
    description: "How to see new internship postings first and apply in the first few days: follow companies, watch career pages, set alerts and use first-seen dates.",
    answer: (D, h) => `<p>Watch company career pages instead of waiting for job boards to repost them, and apply in the first few days. The fastest way is a search that re-reads company boards through the day and sorts by first seen. On Beat the Pile, ${h.n(D.newInterns)} internships were first seen in the past week (as of ${D.at}). Follow the companies you want so you hear when they open internships.</p>`,
    body: (D, h) => `
<h2>Why early matters</h2>
<p>Many employers review applications as they arrive and close a posting once they have enough good candidates. Being in the first group of applicants means a person reads your resume before the pile gets big.</p>
<h2>Five ways to be early</h2>
<ol>
<li><b>Follow companies.</b> On Beat the Pile, following a company (with job alerts on) emails you when it opens internships after a quiet month.</li>
<li><b>Watch what just appeared.</b> The Fresh drops card in Beat the Pile's job search lists companies with roles first seen in the last 48 hours.</li>
<li><b>Use the Opening Radar.</b> Our <a href="/radar/">Opening Radar</a> estimates when companies with past seasons tend to open again (labeled as an estimate).</li>
<li><b>Set a weekly alert</b> for your major so new roles come to you.</li>
<li><b>Have your resume ready</b> so applying takes minutes, not days.</li>
</ol>
<h2>What opened recently</h2>
<p>New internships per day, last 7 days (first seen by our robot): ${h.perDay(D, 7)}. Full trend in the <a href="/report/">Internship Market Report</a>.</p>`,
    faqs: [
      ["How do I find newly posted internships?", "Check new postings every few days, follow the companies you want, and set a weekly alert for your major. Sites that read company career pages directly see new roles sooner than sites that wait for reposts."],
      ["What does first seen mean?", "It's the date our robot first found the listing on the company's board. It can differ from the date the employer says it posted the job, so Beat the Pile shows both."],
    ],
    sources: ["btpReport"],
    related: ["internships-from-company-career-pages", "when-to-apply-for-summer-internships", "avoid-ghost-jobs"],
  },
  {
    slug: "avoid-ghost-jobs",
    title: "How to avoid expired and ghost internship listings",
    short: "Avoid ghost jobs",
    description: "How to spot ghost jobs and expired internship listings, what the research says about how common they are, and how to only apply to roles that are really open.",
    answer: (D, h) => `<p>Apply from the employer's own career page, check that the posting is recent, and be wary of roles that have been open for months or are reposted again and again. Reporting on Greenhouse's own platform data put ghost listings at roughly 18 to 22 percent of job posts. Beat the Pile only lists jobs from a company's own board, re-checks them, and hides a listing after two failed checks in a row.</p>`,
    body: (D, h) => `
<h2>What is a ghost job?</h2>
<p>A ghost job is a posting for a role the company isn't actively trying to fill: it may be kept up to collect resumes, look like the company is growing, or simply forgotten. An expired listing is a real role that already closed but is still shown somewhere.</p>
<h2>How common they are</h2>
<ul>
<li>Reporting on Greenhouse's platform data found about 18 to 22 percent of job posts were ghost listings.</li>
<li>In a 2024 Resume Builder survey of 649 hiring managers, 40 percent said their company had posted a fake job listing that year.</li>
</ul>
<p class="small">These estimates use different methods and don't measure the same thing, so treat them as a range, not a single number.</p>
<h2>How to avoid them</h2>
<p class="tag">Our advice</p>
<ol>
<li><b>Apply on the employer's site.</b> If a listing disappears from the company's own career page, it's closed.</li>
<li><b>Check the date.</b> A role first seen months ago with no updates is less likely to be active.</li>
<li><b>Look for a real team and location.</b> Vague postings with no team, manager or start date are a warning sign.</li>
<li><b>Never pay to apply.</b> That's a scam, not a ghost job (see the FTC's guide).</li>
</ol>
<h2>How Beat the Pile handles it</h2>
<ul><li>Only boards proven to belong to the company.</li><li>Robots re-read boards through the day; a job that disappears from the board is closed.</li><li>A link checker hides a listing after two dead checks in a row.</li><li>Cards show the employer's posting date and our first-seen date separately.</li></ul>`,
    faqs: [
      ["How do I know if an internship posting is still open?", "Open it on the company's own career page. If it's gone there, it's closed. Recent postings with a named team and start date are the safest bets."],
      ["Does Beat the Pile remove expired internships?", "Yes. Listings come from each company's own board, so a role that disappears from the board is closed, and a link checker hides listings after two dead checks in a row."],
    ],
    sources: ["ghostGreenhouse", "ghostResumeBuilder", "ftcJobScams"],
    related: ["internships-from-company-career-pages", "find-internships-early", "beat-the-pile-vs-indeed"],
  },
  {
    slug: "summer-2027-internships",
    title: "Where to find Summer 2027 internships",
    short: "Summer 2027 internships",
    description: "Where to find Summer 2027 internships now: live counts of open Summer 2027 roles, which companies just opened, and where to search by major and state.",
    answer: (D, h) => `<p>Summer 2027 internships are open now. As of ${D.at}, Beat the Pile lists ${h.n(D.summer27)} open internships with "Summer 2027" in the title, out of ${h.n(D.interns)} open internships total (many don't name a season at all). Search company career pages directly, your school's Handshake, and LinkedIn, and apply in the first week a role opens.</p>`,
    body: (D, h) => `
<h2>Open internships by season in the title</h2>
<p class="small">Live as of ${D.at}. Based on the words in each title; ${h.n(D.seasonNotStated)} open internships don't name a season.</p>
${h.seasonTable(D)}
<h2>Search Summer 2027 by major</h2>
<p>${h.areaLinks(D, ["civil", "software", "finance", "mechanical", "marketing", "data", "electrical", "science_health"])}</p>
<h2>Companies opening the most right now</h2>
<p>${h.companyList(D, 10)}</p>
<p><a class="cta" href="/jobs/?q=summer%202027">Search Summer 2027 internships</a></p>`,
    faqs: [
      ["When do Summer 2027 internships open?", "Many large employers open summer roles the fall before, and smaller companies keep posting through spring. Thousands of Summer 2027 internships were already open on Beat the Pile in December 2026."],
      ["Is it too late to apply for Summer 2027 internships?", "No. Companies keep posting into spring, especially smaller firms. Apply early where you can, but keep searching through April."],
    ],
    sources: ["btpReport"],
    related: ["when-to-apply-for-summer-internships", "find-internships-early", "internship-websites-by-major"],
  },
  {
    slug: "internships-from-company-career-pages",
    title: "How to find internships directly from company career pages",
    short: "Internships from career pages",
    description: "Why applying on a company's own career page beats reposts, how to find the right page and job system, and how to watch thousands of career pages at once.",
    answer: (D, h) => `<p>Go to the company's website, find "Careers" or "Jobs", then filter for intern or co-op. Most companies use a job system like Workday, Greenhouse, Lever or iCIMS behind that page. To watch many at once, use a search that reads those boards directly: Beat the Pile reads the boards of ${h.n(D.boards)} companies and links you straight to each application.</p>`,
    body: (D, h) => `
<h2>Why go to the source</h2>
<ul><li>It's the real, current version of the posting.</li><li>Closed roles disappear there first.</li><li>You apply in the employer's own system, which is where recruiters look.</li></ul>
<h2>How to find a company's career page</h2>
<ol><li>Search "<i>Company</i> careers" and open the result on the company's own domain.</li><li>Look for a "Students", "University" or "Early careers" section.</li><li>Filter by intern, internship or co-op, and by location.</li></ol>
<h2>Job systems you'll see</h2>
<p>Workday (myworkdayjobs.com), Greenhouse, Lever, iCIMS, Ashby, SmartRecruiters, Taleo and SuccessFactors run most career pages. Beat the Pile reads all of these, plus several more, and only shows a board after proving it belongs to the company (for example, the company's own website links to it).</p>
<h2>What Beat the Pile can't read yet</h2>
<p>A few systems block automated reading or need a login (for example Paycom, Dayforce, and NEOGOV's government job sites). For those companies, go to their career page yourself.</p>`,
    faqs: [
      ["Is it better to apply on the company website?", "Usually, yes. The company's own career page has the current posting, and applying there puts you straight into the employer's system."],
      ["How does Beat the Pile get its internships?", "Its robots read each company's own job board (Workday, Greenhouse, Lever, iCIMS and more), prove the board belongs to that company, and re-read them through the day."],
    ],
    sources: ["btpReport"],
    related: ["avoid-ghost-jobs", "find-internships-early", "best-internship-websites"],
  },
  {
    slug: "when-to-apply-for-summer-internships",
    title: "When to start applying for summer internships",
    short: "When to apply for summer internships",
    description: "When to start applying for summer internships, by industry, with live data on how many Summer 2027 internships are already open and a month-by-month plan.",
    answer: (D, h) => `<p>Start in the fall before the summer you want, and keep going through spring. Big employers often open summer roles in late summer and fall, around career fair season; smaller companies post through spring. As of ${D.at}, ${h.n(D.summer27)} open internships already say "Summer 2027" in the title on Beat the Pile.</p>`,
    body: (D, h) => `
<h2>A month-by-month plan</h2>
<p class="tag">Our advice</p>
<div class="wrap"><table>
<thead><tr><th>When</th><th>What to do</th></tr></thead>
<tbody>
<tr><td>Summer before</td><td>Update your resume, list target companies, follow them</td></tr>
<tr><td>August to October</td><td>Fall career fairs; apply to large employers as roles open; finance and tech often open earliest</td></tr>
<tr><td>November to January</td><td>Keep applying weekly; follow up two weeks after each application</td></tr>
<tr><td>February to April</td><td>Spring fairs; smaller firms, local companies and late openings</td></tr>
<tr><td>May</td><td>Last-minute openings and summer research positions</td></tr>
</tbody></table></div>
<h2>Why interns are worth it</h2>
<p>NACE's 2026 Internship and Co-op Report found the intern conversion rate rose to 63.1 percent for 2024 to 2025 interns, the highest in five years. An internship is often the shortest path to a full-time offer.</p>
<h2>What's opening right now</h2>
<p>New internships first seen in the past week: ${h.n(D.newInterns)} (the week before: ${h.n(D.newInternsPrev)}). See the <a href="/report/">live report</a> or the <a href="/radar/">Opening Radar</a> for companies expected to open soon.</p>`,
    faqs: [
      ["When should I apply for a summer internship?", "Start in the fall before the summer, around career fair season, and keep applying through spring. Larger companies tend to open earlier; smaller ones keep posting into April."],
      ["Is January too late to apply for summer internships?", "No. Many companies are still posting in January through April. Apply as soon as you see a role you want."],
    ],
    sources: ["naceConversion", "btpReport"],
    related: ["summer-2027-internships", "find-internships-early", "internships-with-no-experience"],
  },
  {
    slug: "internships-with-no-experience",
    title: "How to find an internship with no experience",
    short: "Internships with no experience",
    description: "How freshmen and sophomores land a first internship with no experience: which roles to target, what to put on your resume and where to look.",
    answer: (D, h) => `<p>Target roles meant for first- and second-year students (look for "freshman", "sophomore", "explore" or "early insight" programs), put class projects, clubs and part-time jobs on your resume with results, and apply widely and early. Smaller and local companies, research labs and shadowing programs are good first steps.</p>`,
    body: (D, h) => `
<h2>Where to look</h2>
<ul>
<li><b>Early programs</b> at big companies aimed at first- and second-year students.</li>
<li><b>Smaller local companies</b>, which often have fewer applicants. Try a Near search on <a href="/jobs/">Beat the Pile</a>.</li>
<li><b>Research with a professor</b> or a summer undergraduate research program.</li>
<li><b>Job shadowing and volunteer roles</b> to see the work up close. Beat the Pile lists ${h.n(D.shadow)} open shadowing and volunteer roles.</li>
<li><b>Part-time or hourly work</b> in your field, which counts as experience.</li>
</ul>
<h2>What to put on your resume</h2>
<p class="tag">Our advice</p>
<ul><li>Projects first: class, club, design team or personal, each with a result.</li><li>Leadership and part-time jobs, with what you were responsible for.</li><li>Relevant coursework only if it matches the role.</li></ul>
<h2>Practice the interview</h2>
<p>Beat the Pile's <a href="/#interview">interview practice</a> asks questions about the specific company you type in, which helps when you have little experience to talk about.</p>`,
    faqs: [["Can I get an internship with no experience?", "Yes. Many programs are built for first- and second-year students. Lead with projects and clubs, apply to smaller companies and early programs, and apply as soon as roles open."]],
    sources: [],
    related: ["free-internship-websites", "when-to-apply-for-summer-internships", "internship-websites-by-major"],
  },
  {
    slug: "internship-websites-by-major",
    title: "Best internship websites by college major",
    short: "Internships by major",
    description: "Where to find internships for every major, with live counts of open internships by field and links to current lists for engineering, business, science, healthcare and more.",
    answer: (D, h) => `<p>Every major has internships; they're just spread across different places. Below are live counts of open internships by field on Beat the Pile (${h.n(D.interns)} total as of ${D.at}), with links to each current list, plus the field-specific places worth checking.</p>`,
    body: (D, h) => `
<h2>Open internships by field</h2>
<p class="small">Live as of ${D.at}. Fields are assigned from each job title; a role can only be in one field.</p>
${h.areaTable(D, null)}
<h2>Field-specific places to check too</h2>
<div class="wrap"><table>
<thead><tr><th>Field</th><th>Also check</th></tr></thead>
<tbody>
<tr><td>Engineering</td><td>Your professional society (ASME, ASCE, IEEE, AIChE, IISE), co-op office</td></tr>
<tr><td>Business, finance, accounting</td><td>Firm early-insight programs, your business school's recruiting</td></tr>
<tr><td>Science and healthcare</td><td>Summer undergraduate research programs, hospital volunteer and shadowing programs</td></tr>
<tr><td>Government and policy</td><td>USAJOBS Pathways, state government internship programs</td></tr>
<tr><td>Marketing and media</td><td>Agency internship pages, portfolio sites</td></tr>
</tbody></table></div>
<p>Not sure which field fits your major? See <a href="/majors/">every major</a> mapped to the internships it fits.</p>`,
    faqs: [["Which majors have the most internships?", "On Beat the Pile right now, civil engineering and construction, science and healthcare, and general engineering have the most open internships, followed by supply chain, finance and software. The table on this page updates every day."]],
    sources: ["usajobsStudents", "btpReport"],
    related: ["engineering-internship-websites", "summer-2027-internships", "best-internship-websites"],
  },
];
