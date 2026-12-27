<div align="center">

# All-In-One Free SEO Tool — Open-Source Alternative to Ahrefs, Semrush, Moz &amp; SE Ranking

### 🚀 The complete free SEO platform. 96 dedicated tools: site audits, rank tracking, keyword research, AI search visibility (ChatGPT · Perplexity · Gemini · AI Overviews), content briefs, backlinks, local SEO, white-label client reports, automations — all in one self-hosted app.

### Built for agencies and freelancers, specifically
**Team accounts** with per-client access · **generate every client's report in one run**, then review before anything goes out · an **autonomous agent** that fixes what it finds and can undo any of it · an **embeddable audit widget** that turns your site into a lead source · **proposals** built from real audit findings.

**Replace ₹25,000–₹65,000/month ($300–$770) of SEO subscriptions with one MIT-licensed free tool. Own your data. Works with free AI keys (Gemini, Groq) — no paid APIs required.**

[![License](https://img.shields.io/badge/license-MIT-green.svg)](LICENSE)
[![Stack](https://img.shields.io/badge/Next.js_16-React_19-cyan.svg)](#-tech-stack)
[![Self-Hosted](https://img.shields.io/badge/self_hosted-✓-green.svg)](#-install-in-one-command)
[![Free Forever](https://img.shields.io/badge/free-forever-violet.svg)](#-how-much-you-save)
[![Star us](https://img.shields.io/github/stars/IamRamgarhia/All-In-One-Free-SEO-Tool?style=social)](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool)

> **Use cases:** free seo tool · all in one seo · ahrefs alternative · semrush alternative · moz alternative · open source seo · self-hosted seo · rank tracker · keyword research · technical seo · local seo · AI search optimization (GEO) · LLM citation tracking · backlink checker · content brief generator · white-label client reports · SEO automation for freelancers and small agencies

[![Install](https://img.shields.io/badge/%E2%9A%A1_Install-7C3AED?style=for-the-badge)](#-install-in-one-command)
[![Documentation](https://img.shields.io/badge/%F0%9F%93%96_Documentation-2563EB?style=for-the-badge)](https://dicecodes.com/seo-tool/)
[![How much you save](https://img.shields.io/badge/%F0%9F%92%B0_How_much_you_save-059669?style=for-the-badge)](#-how-much-you-save)
[![Screenshots](https://img.shields.io/badge/%F0%9F%93%B8_Screenshots-0891B2?style=for-the-badge)](#-screenshots)
[![Full feature list](https://img.shields.io/badge/%F0%9F%93%A6_Full_feature_list-4F46E5?style=for-the-badge)](#-full-feature-list)
[![Coming soon](https://img.shields.io/badge/%F0%9F%94%AE_Coming_soon-C026D3?style=for-the-badge)](#-coming-soon)
[![Troubleshooting](https://img.shields.io/badge/%F0%9F%86%98_Troubleshooting-E11D48?style=for-the-badge)](docs/TROUBLESHOOTING.md)
[![FAQ](https://img.shields.io/badge/%E2%9D%93_FAQ-475569?style=for-the-badge)](#-faq)
[![License](https://img.shields.io/badge/%F0%9F%93%9C_License-16A34A?style=for-the-badge)](#-license)

![SEO Tool dashboard — health score, today's priorities, open tasks, latest audit score](docs/screenshots/01-dashboard.png)

</div>

---

## 💰 How much you save

A typical SEO professional pays **₹25,000-₹45,000 per month** ($300-$540) for tools. This one replaces all of them — for ₹0.

### Solo freelancer SEO stack (real prices, 2026)

| Tool you're paying for | What it does | Cost / month |
|---|---|---|
| Semrush Pro | Keyword research, rank tracking, audits | **₹11,700** ($140) |
| Surfer SEO Essential | Content briefs, content score | **₹7,400** ($89) |
| BrightLocal Single | Local SEO, citation tracking | **₹3,300** ($39) |
| Frase | AI content writer | **₹3,800** ($45) |
| ChatGPT Plus | AI assistant | **₹1,700** ($20) |
| **TOTAL** |  | **₹27,900 / month** |
| | | **₹3.35 lakh / year** |
| **This tool replaces all 5** | | **₹0 / month** ✅ |

### Small agency stack

| Tool | Cost / month |
|---|---|
| Ahrefs Lite | **₹10,800** ($129) |
| Semrush Pro | **₹11,700** ($140) |
| Surfer SEO Advanced | **₹18,300** ($219) |
| BrightLocal Multi | **₹6,600** ($79) |
| Frase Team | **₹9,600** ($115) |
| Reporting tool (AgencyAnalytics) | **₹6,300** ($75) |
| **TOTAL** | **₹63,300 / month** |
| | **₹7.6 lakh / year** |
| **This tool replaces all 6** | **₹0 / month** ✅ |

> *Prices accurate as of February 2026. Ahrefs / Semrush / Surfer publish official pricing on their sites — what you actually pay can be higher with add-ons (extra users, extra projects, AI credits).*

> **Where this genuinely replaces them, and where it doesn't.**
>
> A lot of what those tools charge for *is* free data they repackage — Search Console, Analytics, PageSpeed, Trends and autocomplete are all Google APIs you can call yourself, and that's exactly what this does. Site audits, technical SEO, rank tracking, content tooling, reporting and client management are all fully covered here.
>
> Two things are **not** free data, and you should know that before you switch:
>
> - **Backlink index.** Ahrefs and Semrush operate their own web crawlers, and that index is the single biggest thing you pay them for. This tool uses Search Console's backlink data (your own sites only) plus Common Crawl — useful, but not a substitute for a commercial index. If backlink research is core to your work, keep a paid tool or pair this with the free Ahrefs Webmaster Tools.
> - **Exact keyword search volumes.** There is no keyless source for real monthly volumes. Out of the box this tool gives you a directional estimate from Trends, autocomplete and SERP signals, and shows you the raw inputs so you can judge it — it does not invent a number and present it as fact. For real numbers you can connect Google's own Keyword Planner, but know the setup before you count on it: it needs a Google Ads account **and** a Google Cloud project approved for **Basic** API access, which requires brand verification. The tier Google approves automatically (**Explorer**) excludes the Keyword Planner services, and a test-level project returns placeholder data. No charge, but not a one-click connect (see Integrations).
>
> Everything else, you can stop paying for.

---

## ⚡ Install in one command

No Git. No Node knowledge. No terminal, on Windows.

### 🪟 Windows — download the installer

**[⬇️ SEO-Tool-Setup.exe](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool/releases/latest)** — double-click, next, done. It carries its own Node and a finished production build, so there is nothing to install first and nothing to compile; that is why it is ~128 MB. It puts one **SEO Tool** icon on your Desktop, runs the database migrations itself, and opens the app in its own window.

Windows will say **"Windows protected your PC"** — it says that about every program without a code-signing certificate, which costs about $300 a year and would rather defeat the word *free*. Click **More info → Run anyway**.

**Updating keeps your data.** Run the newer installer over the top: it reads the installed version, tells you it is updating from one to the other, and closes the running app itself. Your clients, audits, keywords, rankings and settings live in `%LOCALAPPDATA%\SEO Tool`, outside the program folder, so an update cannot touch them.

### 🍎🐧 macOS / Linux — one line, no toolchain

```bash
curl -fsSL https://raw.githubusercontent.com/IamRamgarhia/All-In-One-Free-SEO-Tool/main/install-prebuilt.sh | bash
```

Downloads a finished build — nothing to compile. Needs **Node 20–26** already on the machine. The payload carries compiled native modules, so there is one per platform and per Node major: the script picks its own, verifies it against the release's `SHA256SUMS.txt`, and refuses a mismatch rather than failing later with `ERR_DLOPEN_FAILED`.

### 🛠️ Build from source instead (any OS)

Slower, needs a toolchain, and the right choice if you want to read and change the code:

```bash
curl -fsSL https://raw.githubusercontent.com/IamRamgarhia/All-In-One-Free-SEO-Tool/main/install.sh | bash
```

This one clones, installs dependencies, finds a free port, runs migrations, builds for production and opens your browser. On Windows, `install.ps1` does the same from PowerShell — but it installs into `$HOME\seo` rather than the folder you run it from, so use the `.exe` above unless you specifically want a source checkout.

### 🐳 Docker manually
```bash
git clone https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool.git && cd All-In-One-Free-SEO-Tool
echo "APP_PASSWORD=pick-something-long" > .env
docker compose up -d
```

Open <http://localhost:3000> and sign in with that password.

> **The password line is not optional.** The container has no other
> authentication, and it cannot see whether Docker published its port to
> your machine only or to the whole internet — so it refuses to start
> without one rather than guess. Without `.env` the container
> crash-loops and `docker compose logs` tells you why.
>
> Running it on a laptop, reachable from nowhere else, and you accept
> the risk? `SEO_ALLOW_NO_PASSWORD=1 docker compose up -d`.

### 📦 What's actually in a release

Prefer to pick the file yourself, or pin a version?
**[⬇️ Latest release](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool/releases/latest)** · [every release](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool/releases)

| Asset | What it is |
|---|---|
| `SEO-Tool-Setup-<version>.exe` | The Windows installer above. Everything included, nothing to install first |
| `seo-tool-prebuilt-<version>-<os>-<arch>-node22.zip` | A finished build for macOS Intel, macOS Apple Silicon and Linux x86-64. What the one-liner downloads; needs Node 20–26 on the machine |
| `SHA256SUMS.txt` | Checksums for the installer and the payloads. The macOS/Linux one-liner checks its own automatically; on Windows, `certutil -hashfile SEO-Tool-Setup-<version>.exe SHA256` compares by hand — worth doing, since the installer is unsigned |
| **Source code (zip)** | GitHub's own source snapshot. Needs Node and a build — that's what `install.sh` does for you |

Each release also has full written notes under
[docs/releases](docs/releases/), and [CHANGELOG.md](CHANGELOG.md) is the
short version of all of them.

### 🔌 WordPress plugin — a separate download

The tool finds problems on any site by crawling it. To **fix** one on a
WordPress site — rewrite a title, add a meta description, write alt text
— it needs a way to write back in. That is this plugin, and it is a
different file from the one above.

**[⬇️ Download the WordPress plugin](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool/raw/main/wordpress-plugin/seo-tool-bridge.zip)** — 30 KB
 · [source](wordpress-plugin/seo-tool-bridge.php) · [readme](wordpress-plugin/readme.txt)

In WordPress: **Plugins → Add New → Upload Plugin**, choose the zip,
Install, Activate. It shows you a key — paste that into the tool at
**Clients → your site → Edit**.

You only need it for sites you want the tool to *change*. Everything
else — crawling, rankings, Search Console, reports, the AI tools —
works without it, on any platform.

### 🖱️ After installing: one icon does everything

**Installed with the Windows `.exe`?** The **SEO Tool** icon on your
Desktop *is* the app — it opens in its own window, starts the server for
you, and closing the window shuts it down. Backups run automatically to
`%LOCALAPPDATA%\SEO Tool\Backups`, and Settings → Backup inside the app
handles the rest. To update, run the newer installer.

**Installed from source or a prebuilt payload?** You get a single
**SEO Tool** icon that opens a control panel in your browser:

| Button | What it does |
|---|---|
| **Start** / **Stop** | Runs the app, or shuts it down |
| **Open the app** | Goes to the right port, whichever one it picked |
| **Update to latest** | Pulls the newest version and rebuilds |
| **Back up now** | A consistent snapshot of your `data.db`, taken with SQLite so nothing in flight is missed |
| **Restore this backup** | Puts a backup back. Asks first, and copies your current data aside so a wrong choice is undoable |
| **Collect info for support** | Gathers diagnostics to paste into an issue |

No terminal, no remembering commands, and nothing to work out about which
file to click. If you delete the icon, double-click `SEO Tool.cmd`
(`SEO Tool.command` on macOS/Linux) in the install folder and press
**Add to Desktop**.

> Docker installs are the exception — the data lives inside a Docker
> volume, so the panel can't reach it. Use `docker compose up -d` /
> `down`, and Settings → Backup inside the app.

### 💻 Running it on your own PC (free, and the most private)

The commands above are the whole thing — the tool runs at
`localhost:3000` and your data never leaves the machine. A single
`data.db` file holds everything; backing up means copying the folder.

Two things worth knowing:

- **It only runs while your computer is on.** Scheduled audits, rank
  checks and the daily agent stop when you shut down. Fine for personal
  SEO; not fine if you want the automation to be automatic.
- **Reaching it from your phone** takes one command and stays free —
  `cloudflared tunnel --url http://localhost:3000` gives you an HTTPS
  URL with no router changes. **Set `APP_PASSWORD` first**, or anyone
  with the link can use your install.

Fully offline is supported too: install [Ollama](https://ollama.com/) for
local AI, and everything except SERP scraping and Google APIs works with
no internet at all.

### ☁️ Running it online for free

**[Oracle Cloud Always Free](docs/HOSTING.md)** is the one major cloud
whose free tier genuinely fits: a persistent disk, no expiry, and far
more RAM than this needs. Install Docker and follow the same steps.

A **$5/month VPS** (Hetzner CX11) is the shortest path if you'd rather
not fight for free ARM capacity. Full walkthroughs for Hetzner, Oracle,
Railway, Hostinger and DigitalOcean are in
**[docs/HOSTING.md](docs/HOSTING.md)**.

> **Vercel + Supabase or Neon won't work** — worth saying plainly,
> because it's the obvious thing to try. The database is a local SQLite
> file, rank checking drives a real headless browser, and the scheduler
> needs a process that stays alive; none of those survive a serverless
> runtime, and Supabase and Neon are PostgreSQL while this is SQLite.
> [The full reasoning is here.](docs/HOSTING.md#vercel--supabase--neon--why-this-doesnt-work)

---

## 📖 Documentation

### **[dicecodes.com/seo-tool](https://dicecodes.com/seo-tool/)**

Every module, every screen, every tool — written out and searchable. The
tool and screen lists are generated from this repository at build time, so
they can't drift away from the code.

| | |
|---|---|
| [Install](https://dicecodes.com/seo-tool/install.html) | Windows, macOS, Linux, Docker, VPS — and what to do when it won't start |
| [First run](https://dicecodes.com/seo-tool/first-run.html) | Your first client, first audit, first report |
| [Every tool](https://dicecodes.com/seo-tool/tools.html) | All 96, what each one reads, and what it gives you back |
| [Every screen](https://dicecodes.com/seo-tool/screens.html) | What each page in the app is for |
| [Clients](https://dicecodes.com/seo-tool/clients.html) · [Audits](https://dicecodes.com/seo-tool/audits.html) · [Keywords](https://dicecodes.com/seo-tool/keywords.html) · [Content](https://dicecodes.com/seo-tool/content.html) | The day-to-day modules |
| [AI visibility](https://dicecodes.com/seo-tool/ai-visibility.html) | Tracking whether ChatGPT, Perplexity, Gemini and AI Overviews cite you |
| [The agent](https://dicecodes.com/seo-tool/agent.html) · [Automation](https://dicecodes.com/seo-tool/automation.html) | What runs unattended, and how to undo any of it |
| [Reports](https://dicecodes.com/seo-tool/reports.html) | White-label PDFs, client portals, scheduled delivery |
| [MCP server](https://dicecodes.com/seo-tool/mcp.html) | Driving all of this from Claude Code or any MCP client |
| [Backup & restore](https://dicecodes.com/seo-tool/backup.html) · [Troubleshooting](https://dicecodes.com/seo-tool/troubleshooting.html) · [FAQ](https://dicecodes.com/seo-tool/faq.html) | When something needs fixing |

**You don't have to go looking for it.** Every screen in the app has a
**?** button in its header that opens the documentation for *that*
screen — and every tool page lands on its own row of the reference, not
at the top of a table of ninety-odd. The anchors are generated from the
same routes the app uses, so they can't point at a heading that isn't
there; a test fails the build if one does.

---

## 📸 Screenshots

> Real screens from the running app. No mockups, no marketing renders.

### Client workspace — the order of work, ranked
![Client workspace showing a 'Start here' checklist at 2 of 3 done — check the site (134 things to look at), agree the keywords and scope (12 keywords tracked), send the client the plan — above a ranked 'What's worth doing for this client' list split into work the agent can do unattended and work that needs a decision, each with a time estimate](docs/screenshots/02-client-overview.png)

Every client opens on the same question: what should happen next, and who has to do it. Work the agent can finish on its own is separated from work that needs a decision, and each item says what it changes and how long it takes.

### 96 dedicated tools, organized by what you came to do
![All Tools page showing 13 category filters — Audits & scoring, Reports, On-page, Schema, Indexing, Speed, Keywords & content, Backlinks & outreach, Local SEO, Competitors & brand, AI visibility, Imports & integrations — and a grid of tool cards including Full SEO health check, SERP feature tracker, Content attack brief, Meta tag generator, SEO code generator](docs/screenshots/03-all-tools.png)

Filter by category or pin your favorites. Each tool is single-purpose and chainable — output of one feeds the next.

### One AI chat for every SEO question
![SEO Chat interface with starter prompts including 'Walk me through Google's confirmed ranking factors in 2026', 'How do I get cited in Google AI Overviews', 'My LCP is 4.2s on mobile — what do I fix first?', and 'Should I block GPTBot? Tradeoffs?'](docs/screenshots/04-seo-chat.png)

One chat for every SEO topic — the AI auto-focuses on the right specialty (technical, on-page, AI visibility, schema, local, hreflang, CWV, and 20+ more). Drop in an image for image-SEO analysis.

### Writing lives in BlogPilot, not here

This tool used to include an AI blog writer. It doesn't any more — drafting
articles is a different job with a different shape, and doing both badly
helped nobody. Writing moved to
**[BlogPilot](https://github.com/IamRamgarhia/BlogPilot-Open-Source-AI-SEO-Content-Studio)**,
its own tool, also MIT and also self-hosted. The Content section in the
sidebar links straight to it.

What stayed here is the technical side: audits, findings, fixes, rank
tracking, reports.

### And there's a global overview, too
![Main agency dashboard with 'Working late, here's what needs attention today' greeting, latest audit score gauge, open tasks counter (73), clients count, audits run (10), and a 5-step setup checklist with progress bar](docs/screenshots/01-dashboard.png)

The home view when you log in. Multi-client overview, today's priorities, and what changed since you were last here.

---

## 📦 Full feature list

> **96 dedicated tools across every SEO discipline.** Everything an SEO professional needs, all in one self-hosted app.

### 🔍 Site audits & technical SEO
✅ Full-site crawler with 30+ on-page checks  
✅ Core Web Vitals (PageSpeed Insights API + local Lighthouse)  
✅ Schema.org validator + generator (Article, Product, LocalBusiness, FAQ, How-To, Review, Recipe, Event, Video, Course)  
✅ Image optimization audit (WebP/AVIF conversion suggestions, alt-text gap finder)  
✅ Broken-link finder + redirect-chain inspector  
✅ Mixed-content detector + HTTPS / SSL audit  
✅ Security headers (HSTS, CSP, X-Frame-Options, Permissions-Policy)  
✅ Mobile-friendliness check + JavaScript-rendering check  
✅ Hreflang validator + sitemap generator  
✅ Robots.txt validator + generator  
✅ Server-log analyzer (Nginx + Apache) — see what Googlebot, GPTBot, ClaudeBot actually crawl  
✅ Issue severity classification (critical / high / medium / low) with Google-doc citations  
✅ "Ignore" / "mark resolved" / "false positive" workflow  
✅ **"I fixed this — check it"** on every finding — re-fetches that one page and marks it resolved **only if the problem is genuinely gone from the live HTML**. Needs no plugin, no API key and no Google account, which makes it the one route to a *verified* fix that every user can reach. If the page still shows the problem it says so and names a page cache as the usual cause, rather than taking your word: "mark resolved" sitting next to it does take your word, and the difference is the point  
✅ Crawl history with diff between two audits

### 📊 Rank tracking & SERP analysis
✅ Rank tracking — unlimited keywords, taken in a rotating daily share (default 30 checks/day, adjustable) so a large list doesn't trip search-engine blocks. The rotation aims for a reading per keyword per week; **whether it gets one depends on having a working source**, and the app tells you when it doesn't — measured on a real install, 16 of 24 keywords had a current position and the other 8 had never been read at all, which now shows up as a problem on the dashboard instead of an empty graph  
✅ **Four rank sources, tried in order and never mixed** — Search Console (free, official, best for sites you own) → self-hosted SearXNG (`docker compose --profile searxng up -d`) → Brave API (BYO key) → headless browser. The browser is last because it mostly doesn't work: measured, Google serves a JS interstitial, DuckDuckGo a CAPTCHA, Bing and Startpage empty shells. A position from one source is never subtracted from a position on another  
✅ Mobile vs desktop tracked separately  
✅ City-level tracking (not just country) with map view  
✅ Competitor rank tracking on the same dashboard  
✅ SERP-feature presence (AI Overview, featured snippet, People Also Ask, video, image pack, FAQ)  
✅ Historical SERP screenshots with diff view  
✅ Striking-distance finder (positions 4-15, ready to push to page 1)  
✅ Keyword cannibalization detector  
✅ Headless-browser SERP scanner (no paid SERP API required)  
✅ Bing Web Search API (free tier) + DuckDuckGo fallback

### 🔑 Keyword research (truly free)
✅ Google autocomplete fan-out (no API key — public endpoint)  
✅ People Also Ask extraction  
✅ Related searches scraper  
✅ Wikipedia entity research  
✅ Reddit topic discovery  
✅ YouTube keyword research (free 10k units/day)  
✅ Search intent classifier (informational / navigational / transactional / commercial)  
✅ Keyword clustering by topic + intent  
✅ Difficulty estimate from SERP analysis  
✅ CSV import / export + Google Sheets sync  
✅ **Google Keyword Planner** (optional add-on; needs a Google Ads account plus a Google Cloud project with **Basic** API access, which requires brand verification — and on the prebuilt download, one `pnpm add google-ads-api`, because its protobuf bundle is 120 MB and most installs never connect Ads) — real monthly searches and competition; finds keywords for you automatically, ranks them by demand, and feeds them to the daily agent, blog/GBP post automations and the MCP server
✅ Keyword history with annotations on key dates

### ✍️ Content
✅ AI-powered content brief generator (target length, headings, semantic keywords, PAA, competitor analysis, internal linking suggestions)  
✅ Real-time content score (paste a draft, see what's missing)  
✅ Content gap analysis vs competitors  
✅ Content decay detector — pages losing traffic ranked by recovery value  
✅ Editorial calendar with workflow (idea → outline → draft → review → published)  
✅ Topic cluster builder with pillar/cluster visualization  
✅ Content templates library (how-to, listicle, comparison, ultimate guide, case study)  
✅ AI assistant — rewrite, expand, generate titles, optimize paragraphs  
✅ Plagiarism + AI-content detector before publishing  
✅ Image generation (Stable Diffusion local or BYO key)

### 🔗 Backlinks
✅ Backlink profile (GSC + Ahrefs Webmaster Tools — both free for verified sites)  
✅ New backlinks earned alerts  
✅ Lost backlinks with recovery priority  
✅ Toxic-link heuristic flagging  
✅ Disavow file generator  
✅ Outreach hub: prospects, templates, sent, replied, won  
✅ Link opportunities (competitor backlinks you don't have)  
✅ Broken link building (find broken pages on sites linking to your topic)  
✅ **314 curated backlink prospects across 50+ countries** (built-in directory)

### 👥 Competitors
✅ Auto-detected + manually added competitor list  
✅ SERP overlap (keywords they rank for that you do/don't)  
✅ Content tracker (what they published recently)  
✅ Backlink delta (new links they earned)  
✅ Change monitoring (alert when they update key pages)  
✅ SERP head-to-head with side-by-side screenshots  
✅ Share of voice — % of tracked-keyword visibility yours vs theirs

### 🤖 AI search visibility (the 2026 differentiator)
> Google AI Overviews now appear on **47% of commercial queries** ([Semrush AI Overview study, 2025](https://www.semrush.com/blog/google-ai-overviews-study/)). Gartner projects a **25% organic-traffic drop by 2028** ([Gartner 2024 prediction](https://www.gartner.com/en/newsroom/press-releases/2024-02-19-gartner-predicts-search-engine-volume-will-drop-25-percent-by-2026-due-to-ai-chatbots-and-other-virtual-agents)). Most SEO tools haven't caught up. This one has.

✅ LLM mention tracker — weekly checks across ChatGPT, Perplexity, Claude, Gemini, Google AI Overviews  
✅ **Citation landscape** — the domains getting cited for your topics, ranked, with your own share. The question the paid GEO tools sell on: *who is being cited instead of me*  
✅ **Counts only answers where the model actually searched the web.** Every check records whether it searched or answered from training memory, and memory answers are excluded — they describe what a model absorbed months ago, not what AI search cites today. Most tools in this category don't draw the distinction  
✅ **Says when the sample is too small.** A ranking built from three answers is labelled as such, not presented as a share of voice  
✅ Reddit monitoring for brand + competitor mentions  
✅ AI-bot crawl tracking from server logs (GPTBot, ClaudeBot, PerplexityBot, OAI-SearchBot frequency)  
✅ `llms.txt` manager (generate, validate, monitor — emerging web standard)  
✅ robots.txt AI-bot policy builder (decide which AI bots to allow/block)  
✅ AI Overview presence tracker per query  
✅ Optimization suggestions (chunkable content, factual structure, citation-worthy formatting)  
✅ GEO/AEO (Generative Engine Optimization / Answer Engine Optimization) tactics built-in

### 📍 Local SEO
✅ Google Business Profile manager (direct GBP API integration)  
✅ Review hub — aggregates Google, Yelp, TripAdvisor, Trustpilot, Facebook  
✅ Citation tracker across 50+ niche directories  
✅ NAP-consistency checker  
✅ Local rank tracker by physical location within city  
✅ Local pack visibility (3-pack tracking)  
✅ Service-area page generator for multi-location businesses  
✅ Local schema templates by business type (Restaurant, Lawyer, Plumber, Dentist, Salon, etc.)  
✅ GBP photos manager + scheduler  
✅ GBP posts scheduler  
✅ Geo-IP testing — see how your site appears from different locations

### 💼 Paid ads (Ads Funnel Architect)
✅ Multi-platform support — Meta, Google Search / Display / Shopping, LinkedIn, TikTok, YouTube  
✅ Funnel-stage planner (awareness → consideration → conversion → retention)  
✅ Ad-copy generator with platform-specific rules (character limits, CTA conventions)  
✅ Keyword research for Google Ads  
✅ Landing-page audit for ads (Quality Score / Relevance prediction)  
✅ ROAS calculator + budget allocator  
✅ Image-prompt generator for ad creatives

### 📑 Reports & client management
✅ **Generate every client's report in one run** — pick clients, pick a template, one button  
✅ **Review queue** — batches produce drafts. Nothing reaches a client until you've read it and approved it, and sending delivers the exact PDF you approved rather than a fresh render  
✅ White-label PDF reports with your branding (logo, color, footer)  
✅ AI-generated executive summary (formula: [Direction] + [Win] + [Priority])  
✅ Report templates (Executive, Detailed, Technical, Local, E-commerce, Custom)  
✅ Scheduled monthly delivery via email, signed with your agency's details  
✅ Client portal with magic-link access — fully white-labelled, `noindex`, no app chrome  
✅ Invoice generator (₹INR + UPI / $USD) — 1-page A4, branded  
✅ Manual data inputs (outreach, links built, comments) integrated into reports  
✅ Work-completed-this-month auto-populated from completed tasks

### 💼 Winning the work
✅ **Embeddable audit widget** — one iframe on your site. Prospects grade their own domain, see what's wrong, and leave an email  
✅ **Leads inbox** — every lead arrives with a score and the actual findings, so your first reply writes itself. One click turns a lead into a client  
✅ **Proposal generator** — turns an audit into a document someone signs. Scope derived from real findings; you set the pricing  
⚠️ Deliberately no traffic, ranking or revenue forecasts in proposals — a crawl can't support them, and a proposal is the one document a client keeps and holds you to

### 🛠️ Tasks & workflow
✅ Today / This week / This month views  
✅ Kanban + List + Calendar views  
✅ Niche-aware task templates (Local, E-commerce, SaaS, Blog, Services)  
✅ Tech-stack-aware overrides (WordPress, Shopify, Next.js, Webflow, Wix)  
✅ **Templates read your site before making work** — homepage, robots.txt, sitemap and response headers are checked first, so you aren't handed tasks you finished years ago. The evidence goes in your activity log, and anything it can't verify stays on the list  
✅ Auto-task generation from audit findings  
✅ Recurring task scheduler  
✅ Time tracking per task  
✅ Comments + attachments + completion log

### 🤖 Automations & the autonomous agent
✅ **Autopilot** — the agent plans work from your audits, applies fixes, verifies them by re-reading the page, and turns everything it can't fix into tasks  
✅ **Four autonomy levels**, defaulting to the cautious one: off · suggest only · fix the obvious things · full autopilot. "Suggest only" never touches a live site  
✅ **Every change is reversible** — the previous value is read from the CMS before writing, and one click puts it back. If the previous value can't be read, the change doesn't happen  
✅ **"Applied" and "verified" are different states** — a CMS accepting a change isn't the same as it taking effect, and the UI shows which  
✅ **It closes the loop** — after applying a fix it re-fetches the live page and resolves the audit finding **only if the problem is actually gone**, then finishes the task that finding created. A page cache serving the old title is reported as "applied but not live yet", not as a success  
✅ **It tells you whether the work helped** — each confirmed change is compared against that page's Search Console numbers for the 28 days before and after. It refuses to show a figure before 28 full days exist, refuses to read a percentage off a page with under 100 impressions, reports losses as prominently as gains, and says "measured, not attributed" every time, because Google and your competitors moved in those 28 days too  
✅ **Work is ranked by the traffic the page actually gets**, not by finding type — severity weighted by Search Console impressions, so a missing description on your busiest page outranks the same problem on a page nobody visits. With no Search Console connected it says it is ordering by severity instead of pretending otherwise. Findings that *suppress* their own traffic (noindex, blocked by robots) are never demoted for having none  
✅ **"Try it on 3"** — instead of asking you to grant a tool permanent authority over a client's live site on day one, it offers to apply three safe changes now and show you each one with its previous value. No setting changes either way  
✅ **It can fix 30 of the crawler’s 73 finding types on its own** — page titles · meta descriptions · image alt text (one action per image, not per page) · canonical tags · robots directives · Open Graph and Twitter tags · schema markup · redirects · site hardening · your robots.txt AI-crawler policy · **internal links to orphan pages**. A test holds 30 as a floor, so coverage can't quietly regress  
✅ **Any site behind Cloudflare**, not just WordPress — and a page the agent can't edit is reported as a skip, not a failure  
✅ **Orphan-page linking** — finds pages nothing on your site links to, picks the most relevant existing page, and links it using a phrase already in that article. No model invents the anchor text, so it can't write words you didn't. Body edits need review unless you turn autonomy all the way up  
✅ Guardrails: changes-per-run, changes-per-day, and a cooldown so it can't thrash the same page  
✅ Full audit trail — what it did, why, what it looked like before  
✅ **Daily agent runs ~20 automated jobs every day** — rank checks, audit refreshes, robots/sitemap watch, traffic-drop alerts, competitor and brand monitoring, GBP checks, alert generation — plus a weekly block (AI audit, SERP features). Capped jobs rotate through every client, so the 31st client gets its turn too  
✅ **Nightly tool sweeps** — checks run on their own and keep what they find, so a finding outlives the browser tab you ran it in  
✅ Workflow builder (drag-and-drop trigger → conditions → actions)  
✅ Pre-built workflow templates  
✅ Page change monitoring (alert on meta / H1 / title changes)  
✅ Custom monitors (brand mentions, SERP feature changes)  
✅ Webhook endpoints (incoming + outgoing)  
✅ Notification rules (Slack / Discord / Teams / email)

### 🧩 Use it from Claude, Cursor, or any MCP client
✅ **Built-in MCP server** — point Claude Code, Claude Desktop or Cursor at your install and ask questions in plain English against your own data ([setup](docs/mcp-server.md))  
✅ **31 tools**, backed by the joined history — crawl findings, rank movements, AI citations, Search Console indexing and every change the agent made, in one place. Most SEO MCP servers wrap a single API; "why did this page drop last month" needs all of it  
✅ **It can act, and undo** — `run_agent` respects your autonomy setting exactly as the scheduler does, so at the default nothing is written to a live site  
✅ **Numbers arrive with their provenance.** A Search Console average and a browser scrape are different measurements, so movement between them is reported as *not comparable* rather than as a confident "up 6 places" that never happened  
✅ **stdio by default** — no port, nothing listening, runs as whoever owns the database file. A remote endpoint (`/api/mcp`, Streamable HTTP) exists for connectors and stays off until you generate a token  
✅ **Read-only tokens for chat apps** — the remote endpoint issues a token that can read everything and change nothing, so a connector cannot edit a live site. Requests are capped per token
✅ **Your Claude app can be the AI inside this tool** — connect it, say "Be the AI behind my SEO tool", and the briefs, rewrites, summaries and assistant in here are written on the plan you already pay for. No API key; keep that chat open while you work  
✅ **Six Claude Code skills** ([`plugins/seo-tool`](plugins/seo-tool/)) — audit report, client setup, fix pass, keyword plan, an AI backend loop that writes for the app's own pages, and a task runner that picks a task off the list and finishes it inside the client's own repo (Astro, Next.js, plain HTML). Written as multi-step workflows over the MCP tools rather than one call each. A test fails the build if a skill names a tool the server does not serve  

### 🔌 Integrations
✅ **One setup page** (`/connect`) — every connection in one place, with what each one gets you, what you lose without it, how long it takes, and step-by-step instructions written for someone who's never seen that vendor's console  
✅ Nothing is required. The tool is fully usable with no keys at all  
✅ Google Search Console (free OAuth)  
✅ Google Analytics 4 (free OAuth)  
✅ Google Business Profile (free OAuth)  
✅ **Google via service account** — connect without a consent screen or a browser, which is what you want on a server  
✅ Bing Webmaster Tools  
✅ Yandex Webmaster — queries, clicks, pages in search, problems and sitemaps, kept separate from Google's numbers  
✅ WordPress plugin — read/write meta, schema, redirects, alt text, robots.txt  
✅ Shopify integration  
✅ Webflow integration  
✅ Slack / Discord / Microsoft Teams webhooks  
✅ Email digests (SMTP)  
✅ **AI providers (BYO key, all optional):** OpenAI · Anthropic · Gemini · Groq · OpenRouter · DeepSeek · Perplexity · **Ollama (local, fully offline)**

### 🎨 Tech-stack-aware recommendations
> The killer feature most tools don't have. Every fix is tailored to YOUR site's CMS.

Detected automatically via Wappalyzer + HTTP signatures. Recommendations adapt per stack:

| Your stack | Example recommendation |
|---|---|
| WordPress + Astra theme + SiteGround | "Install LiteSpeed Cache + enable SG Optimizer caching at Site Tools → Speed" |
| Shopify + Dawn theme | "3 abandoned apps still loading scripts in Settings → Apps. Remove these 3." |
| Next.js 14 + Vercel | "Replace `<img>` with `next/image` on 8 detected pages. Add `priority` to LCP image." |
| Webflow | "Use Webflow's built-in SEO fields — 4 pages missing description." |
| Wix | "Wix has speed limits you can't fully fix. Here's what's controllable." |

### 🎓 Learn (built-in education)
✅ SEO basics course (12 interactive lessons, 3-5 min each)  
✅ Glossary — every term with hover tooltips throughout app  
✅ Tech-stack guides per platform  
✅ Best-practices library citing Google's actual documentation  
✅ Google algorithm-update tracker (pulls from Search Status Dashboard)

### 👥 Team (for agencies)
✅ **Accounts are opt-in** — one person on one laptop needs none, and nothing changes for them  
✅ Settings → Team: whoever registers first becomes the owner, everyone else joins by invite link  
✅ Four roles — owner, manager, member, client viewer  
✅ **Per-client access** — assign a member to three of your eighteen clients and that's all they see, everywhere: dashboard, tasks, reports, keywords. Typing another client's URL returns a 404, not a 403, so the roster itself stays private  
✅ Deactivate rather than delete, so their name stays on the work they did  
✅ Task completions, activity and tool runs record who did them  
⚠️ Invite links are shown for you to copy, not emailed — no SMTP setup needed to add a second person

### 🔐 Privacy & data ownership
✅ **All data in a single SQLite file on your machine** — no cloud sync, no telemetry, no phone-home, no analytics  
✅ API keys + OAuth tokens encrypted at rest (AES-256-GCM)  
✅ Passwords hashed with salted scrypt; sessions signed, 14-day expiry, revoked immediately on password change or deactivation  
✅ Backup = copy the install folder  
✅ Works fully offline with Ollama for AI  
✅ Default-bind to localhost — LAN exposure is opt-in via `APP_PASSWORD` or real accounts

---

## 🔮 Coming soon

Actively in development for the next 3-6 months. Want one of these sooner? Open an issue and tell us — community demand bumps it up the queue.

| Coming | What it does |
|---|---|
| 🛍️ **Shopify app** | One-click installer in Shopify App Store. Read/write product + collection meta, manage redirects, edit theme files, push JSON-LD schema. |
| 📱 **Full mobile app experience** | The app already installs as a PWA; next is push notifications, offline rank reading and "tap to check ranking" on the go. |
| 🔗 **CRM integrations** (HubSpot, Pipedrive, Salesforce, Zoho) | Revenue-per-page reporting. Map organic traffic → leads → deals closed → revenue. Stakeholder reports finally show ROI in dollars, not just rankings. |
| 📊 **Stakeholder report variants** | Same data, different audiences. CEO sees revenue and ROI. CMO sees traffic and pipeline. CTO sees technical health. |
| 🎙️ **Voice-to-task + meeting-notes integration** | Record a client call, tool transcribes + extracts action items into tasks. Fireflies / Otter integration. |
| 🔌 **Plugin marketplace** | Community-built extensions. Ship your own audit rule, niche template, report block. |
| 🧠 **Custom dashboards** | Drag-and-drop dashboards per client. |
| 🗂️ **Client archive** | Pause a client — off the lists and out of automations — without deleting its history. |

**Already shipped** (these used to be listed here): browser extension (`extension/` — capture any page as a client, competitor, monitor or audit), programmatic SEO generator (**Tools → Programmatic SEO**), hreflang validator and generator, GitHub PR generation for developer clients, team accounts with roles and per-client access plus a capacity view, and chart annotations.

See [ROADMAP.md](docs/ROADMAP.md) for the full v2 + v3 roadmap (~30 items). Community feedback shapes prioritization — file an issue with the 🔮 label.

---

## 🆚 vs Ahrefs, Semrush, and the rest

| | **This tool** | Ahrefs | Semrush | SerpBear | SEO Panel |
|---|---|---|---|---|---|
| Cost / month | **₹0** | ₹10,800-₹125,000 | ₹11,700-₹42,000 | ₹2,000 SERP API | Free |
| Data ownership | **You** | Them | Them | You | You |
| Rank tracking limit | **Unlimited** | 100-10,000 | 500-5,000 | Unlimited | Limited |
| Modern UI | ✅ | ✅ | ✅ | ✅ | ❌ (2010-era PHP) |
| AI features | **BYO key, free** | Built-in (charges extra) | Built-in (charges extra) | ❌ | ❌ |
| Local SEO | ✅ Full GBP integration | Limited | ✅ Add-on | ❌ | Basic |
| AI Overview tracking | **✅** | Limited | Limited | ❌ | ❌ |
| White-label reports | **✅ Free** | Higher tiers only | Higher tiers only | ❌ | ✅ |
| Daily automation | **~20 jobs, every client** | Manual | Manual | Manual | Limited |
| Source available | **✅ Audit it yourself** | ❌ | ❌ | ✅ | ✅ |
| Works offline | **✅ with Ollama** | ❌ | ❌ | ❌ | ❌ |
| Tech-stack-aware fixes | **✅** | ❌ | ❌ | ❌ | ❌ |
| Ad funnel architect | **✅ All major platforms** | ❌ | Basic | ❌ | ❌ |

---

## ⚡ First 5 minutes after install

1. **Add a client** at `/clients/new` — paste a domain, the tool auto-detects tech stack + niche
2. **Connect Google** under Settings → Integrations (free GSC + GA4 + PageSpeed)
3. **Pick AI provider** under Settings → AI:
   - 🆓 **Ollama** — free, private, fully offline  
   - 🆓 **Gemini / Groq / OpenRouter** — free tiers, just paste an API key  
   - 💰 OpenAI / Anthropic — paid, BYO key
4. **Run your first audit** — click "Run audit" on any client
5. **Watch the daily agent kick in 24h later** — ~20 automated jobs, every client

---

## 🛠️ Tech stack

- **Next.js 16** (App Router) + **React 19** + **TypeScript** strict
- **SQLite** (better-sqlite3) + **Drizzle ORM** — one file, no Postgres required
- **Playwright** (headless Chromium) — rank checking, SERP scraping, GBP scraping
- **Tailwind 4** + **motion** library + **shadcn**-style components
- **Satori** + **resvg-js** for OG-image generation (no headless Chrome)
- **PDFKit** for reports + invoices
- Optional: **Ollama** for local AI, **Browserless** for remote Chromium

Runs on a $5/month VPS (1 GB RAM) for solo / small-agency use. See [`docs/HOSTING.md`](docs/HOSTING.md) for Hetzner / Railway / Hostinger guides.

---

## ❓ FAQ

<details>
<summary><strong>Is this really free?</strong></summary>

Yes — fully self-hostable under the **[MIT License](LICENSE)**. No usage limits, no feature gates, no telemetry, no commercial restrictions. Use it for personal SEO, paid freelance client work, running an agency, building a paid SaaS on top, or anything else. The MIT license is one of the most permissive open-source licenses there is.
</details>

<details>
<summary><strong>How does it work without paid API keys?</strong></summary>

The tool ships with a headless Chromium browser pool that scrapes Google, DuckDuckGo, and Bing for SERPs, autocomplete, related searches, and rank checks. Adding free Google API keys (GSC, GA4, PageSpeed — all free tiers, no credit card) makes it faster and more accurate, but isn't required.
</details>

<details>
<summary><strong>Can I use this for client work as a freelancer or agency?</strong></summary>

Yes. Charging clients for your SEO services using this tool is completely allowed — that's not "selling the software," it's selling your service. You can white-label reports with your own brand, run it on your own infrastructure, and bill clients however you want.
</details>

<details>
<summary><strong>Can I use my ChatGPT Plus or Claude Pro subscription instead of pasting an API key?</strong></summary>

Yes. Connect your chat app to this tool over MCP, then say **"Be the AI behind my SEO tool"** in it. When a page in here needs something written, your chat app picks it up, writes it, and the result appears on the page. Claude Code, Claude Desktop and Cursor connect directly on the same computer.

Two limits worth knowing. The chat has to stay open and waiting, because a chat app cannot be woken from outside, and it uses your plan's normal message limits. For work that runs overnight, add a free Gemini or Groq key, or run Ollama; it takes over whenever the chat app is closed.

Your subscription is not turned into an API key, which no tool can do: your own app does the writing. Setup is in Settings → AI connection, and the details are in [docs/mcp-server.md](docs/mcp-server.md#be-the-ai-inside-the-app).
</details>

<details>
<summary><strong>How does it compare to Ahrefs / Semrush?</strong></summary>

Ahrefs and Semrush have larger backlink indexes and pay for premium SERP APIs at scale. This tool uses free Google APIs + headless browsers, which is slower at huge scale but free forever. For SEOs managing 1-25 client websites, the difference rarely matters — and you'll save ₹3-7 lakh/year ($3,000-$7,000).
</details>

<details>
<summary><strong>Does it run on a $5/month VPS?</strong></summary>

Yes. Tested on Hetzner CX11 (1 GB RAM). Daily agent + 5 clients with full rank tracking fits comfortably. The headless browser pool is the dominant resource — disable it in Settings if you only need audits + content tools.
</details>

<details>
<summary><strong>Can I run this fully offline?</strong></summary>

Yes. Install [Ollama](https://ollama.com/) for local AI (Llama 3.2 / Phi-3 / Mistral). SERP scraping and Google API calls still need internet, but everything else — audits, content, schema, internal linking, reports — runs offline.
</details>

<details>
<summary><strong>How is data stored?</strong></summary>

A single `data.db` SQLite file in your install folder. API keys and OAuth tokens are encrypted at rest with AES-256-GCM. Backup = copy the folder. Migrate machines = copy the folder.
</details>

<details>
<summary><strong>What about SEO Panel / SerpBear / SEOnaut / RustySEO?</strong></summary>

This tool absorbs the best ideas from each: SEO Panel's multi-client + white-label, SerpBear's rank tracking + GSC integration, SEOnaut's severity-classified audits, RustySEO's local AI + log analysis. Plus genuinely new pieces no other open-source tool has: LLM-citation tracking, ad-funnel architect, content decay detector, niche-aware task templates, tech-stack-aware recommendations.
</details>

<details>
<summary><strong>Does it support non-English sites?</strong></summary>

Yes. Audits and rank tracking work for any country and language (country + BCP-47 language stored per client). Content generation respects the configured language. UI is English-only for now — translations welcome via PR.
</details>

<details>
<summary><strong>What if my CMS isn't supported?</strong></summary>

The tool detects 2,500+ technologies via Wappalyzer. Tech-stack-aware recommendations exist for WordPress, Shopify, Next.js, Webflow, Wix, Squarespace, Laravel, custom PHP, and ~20 more. For anything else, you get generic recommendations + a "give my developer instructions" button that generates a clear ticket.
</details>

---

## 👋 Who built this?

**Built solo by [Prince Ramgarhia](https://github.com/IamRamgarhia) (DiceCodes)** — a full-stack developer based in Punjab, India, building products end-to-end.

This SEO platform exists because every existing tool either costs ₹10,000+/month or has critical gaps (no AI-search tracking, no integrated workflow, dated UI). Rather than pick one, I built the integrated tool I wanted as a freelance SEO myself: modern stack, free-first, privacy-first, tech-stack-aware.

**Other shipped work:**
- 🌐 [dicecodes.com](https://dicecodes.com) — portfolio + past projects
- 🧾 [Free GST Billing Software](https://github.com/IamRamgarhia/Free-GST-Billing-Software) — open-source invoicing for Indian small businesses

**Why trust a solo project over established SaaS?**
- The full source is here — read it, audit it, fork it
- Issues + PRs get a same-week response (solo dev = no support-tier roulette)
- **MIT license** guarantees the tool stays free for everyone forever — even if DiceCodes vanishes tomorrow, anyone can continue, fork, or commercialise it

**Want to hire the builder for your own product?** See [Need custom software?](#-need-custom-software-like-this-we-build-it) below.

---

## 📜 License

**[MIT License](LICENSE)** — one of the most permissive open-source licenses in existence.

### ✅ You CAN, freely:
- Self-host for your own SEO work (any scale)
- Use it for paid freelance / agency client work
- Modify, fork, and adapt the code
- **Sell** the software or a modified version
- Offer it as a **paid hosted SaaS**
- Re-license your fork under any license you want
- Bundle it inside a commercial product

### Only requirements:
- Keep the MIT copyright + permission notice in copies / substantial portions
- That's it. No other strings attached.

A maintainer credit + "support this project" donation prompt is included in the app, but neither is a license requirement — you can strip them in your fork. Asking nicely: leaving the credit in place helps other SEOs find the project.

---

## 🙏 Credits

- **[google-ads-api](https://github.com/Opteo/google-ads-api)** by [Opteo](https://opteo.com) (MIT) — the Google Ads client library behind the Keyword Planner integration.
- **[gsc-mcp-lionkiii](https://github.com/lionkiii/google-searchconsole-mcp)** — the Search Console / Keyword Planner MCP server whose approach to Ads authentication this integration follows.

---

## ⭐ Support this project

If this tool saves you a ₹10,000+/month Ahrefs subscription, the cheapest way to say thanks:

- **⭐ Star this repo** — helps other SEOs discover it (huge impact, zero cost)
- **💜 Tip via UPI** — `princeramgarhiaa-1@okaxis` (QR + preset amounts in the app)
- **💳 Donate via PayPal** (international, cards / bank / PayPal balance) — <https://www.paypal.com/donate/?business=princeramgarhiaa@gmail.com&currency_code=USD&item_name=Support%20DiceCodes>
- **🛠️ Contribute** — open issues, send PRs, suggest features. In the app: profile menu → **Report or suggest something**

---

<div align="center">

## 🚀 Need custom software like this? We build it.

**DiceCodes builds full-stack web apps end-to-end — solo, no agency overhead.**

This entire SEO platform (96 dedicated tools, AI daily agent, headless browser pool, white-label reports) was built by one person. If you have a startup idea, an internal tool you wish existed, or a SaaS product to launch — we can build it.

| What we build | Typical timeline |
|---|---|
| 🚀 **Startup MVPs** — idea → shipping product | 4-12 weeks |
| 🤖 **AI-powered apps** — RAG, agents, automation workflows | 4-8 weeks |
| 🛠️ **Internal tools + dashboards** for ops teams | 2-6 weeks |
| 💼 **SaaS platforms** with billing, auth, multi-tenancy | 8-16 weeks |

📧 **Email [Contact@dicecodes.com](mailto:Contact@dicecodes.com?subject=Custom%20software%20enquiry)** to start your build  
🌐 **See past work at [dicecodes.com](https://dicecodes.com)**

> *Separate from the SEO tool's license — that conversation is about reselling THIS software. This is about building NEW software for your idea.*

---

## Built by [DiceCodes](https://dicecodes.com)

Solo-built. No VC. No growth team. Just one developer trying to make pro-grade SEO tooling permanently free for everyone.

**🌐** [dicecodes.com](https://dicecodes.com) · **📧** [Contact@dicecodes.com](mailto:Contact@dicecodes.com) · **🐙** [GitHub](https://github.com/IamRamgarhia/All-In-One-Free-SEO-Tool)

---

### Tags

`seo` `seo-tool` `seo-software` `self-hosted` `open-source-seo` `ahrefs-alternative` `semrush-alternative` `rank-tracker` `site-audit` `keyword-research` `backlink-analysis` `local-seo` `ai-seo` `geo-seo` `aeo` `llm-seo` `chatgpt-seo` `free-seo-tool` `wordpress-seo` `shopify-seo` `nextjs` `sqlite` `playwright` `typescript` `india`

</div>
