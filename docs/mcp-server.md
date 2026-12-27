# Using this tool from Claude, Cursor, or any MCP client

This install can act as an MCP server, so an AI assistant can work
against your own SEO data directly — no exporting, no pasting screenshots
into a chat window.

## Why this one is different

Most SEO MCP servers wrap a single API, usually Search Console. This one
is backed by the store this tool already keeps: crawl findings, rank
history from two different sources, AI-citation checks, and a log of
every change the automated agent made to your live site. It reads Search
Console too, but the point is that it reads it *alongside* the rest.

That matters for the questions people actually ask. "Why did this page
drop last month" needs the rank history *and* the audit *and* what the
agent changed, joined. One API can't answer it.

It can also **act** — and undo what it did.

## Setup

### Local (stdio) — Claude Desktop, Claude Code, Cursor

The client spawns the server as a child process. Nothing is exposed and
no token is used.

Settings → AI connection renders this config with your real install path,
the node binary already running the app, and the local tsx — absolute
paths rather than npx, which is what makes it work on Windows. Copy it
from there, or adapt:

```json
{
  "mcpServers": {
    "seo-tool": {
      "command": "/absolute/path/to/node",
      "args": [
        "/absolute/path/to/this/repo/node_modules/tsx/dist/cli.mjs",
        "/absolute/path/to/this/repo/scripts/mcp-server.ts"
      ],
      "cwd": "/absolute/path/to/this/repo",
      "env": {
        "SEO_DB_PATH": "/absolute/path/to/data.db"
      }
    }
  }
}
```

SEO_DB_PATH is optional if you use the default location. An installed copy
(the Windows installer or the prebuilt download) uses
`scripts/mcp-bridge.mjs` instead, which passes calls to the running app, so
the app has to be open. Settings shows the right one. Restart the
client afterwards; MCP servers are read at startup.

Check it with `pnpm test:mcp`, which spawns the server and speaks the
protocol to it against a throwaway database.

### Remote (Streamable HTTP)

Off until you turn it on. Settings → AI connection generates tokens;
until one exists the endpoint answers 503.

There are two, and the difference matters:

- **Read-only** — reaches only the tools that read. It cannot run the
  agent or apply a fix. This is the one to paste into a chat app.
- **Full access** — everything, within your autonomy setting. Generate it
  only if you want to drive changes from a chat.

```
claude mcp add -t http seo-tool http://localhost:PORT/api/mcp -H "Authorization: Bearer YOUR_TOKEN"
```

Check it with `pnpm test:mcp:http FULL_TOKEN READ_ONLY_TOKEN` against a
running app. The second argument is optional; passing it also checks that
the read-only token is refused when it tries to write.

## What it can do

**Reading**

| Tool | Answers |
|---|---|
| `list_clients` | Which sites are set up here. Start here — everything else takes a clientId. |
| `get_client_overview` | Audit score, open issues by severity, keywords tracked, what's connected. |
| `list_audit_issues` | Technical problems from the latest crawl, filterable by severity and type. |
| `get_keyword_rankings` | Positions and movement over a window, each with its source. |
| `get_keyword_ideas` | Google Keyword Planner ideas with real monthly searches and competition. Needs Google Ads connected **and** the optional Ads add-on installed — see below. |
| `get_ai_visibility` | Individual AI-assistant checks and their citations. |
| `get_citation_landscape` | Which domains get cited for your topics, ranked, with your own share. "Who is being cited instead of me." |
| `list_agent_actions` | What the agent changed, and whether it can still be undone. |
| `get_recent_agent_runs` | Recent agent runs and their summaries. |
| `list_proposed_fixes` | Work queued for a person to approve, with the current value and the rules any replacement has to satisfy. |
| `get_client_knowledge` | What this install knows about the business, and whether a person or a site read established it. |
| `get_review_backlog` | Business Profile reviews, which still need an answer, and which replies came from here rather than Google's own app. |

**Reading Search Console.** Needs a connected property. Read-only, because
the Google connection only holds the read-only scope — this install cannot
submit or delete a sitemap.

| Tool | Answers |
|---|---|
| `inspect_url` | Google's index record for one URL: indexed or not and why, the canonical Google chose against the one the page declares, robots and fetch state, rich-result issues, last crawl. |
| `check_indexing` | Inspects the pages with the most impressions over 30 days and sorts them by cause — not indexed, robots.txt, noindex, fetch problems, canonical overridden. Each page uses one of the property's 2,000 daily inspections. |
| `compare_search_periods` | Two back-to-back periods with the queries or pages that gained and lost the most clicks. Both end on the newest day Google has finished counting, so a part-counted day cannot read as a drop. |
| `list_sitemaps` | Sitemaps submitted, when Google last read each one, errors, warnings and URLs submitted. |

**Tasks and the review queue**

For work done in a client's own project folder (Astro, Next.js, any local repo). Set the folder under Clients → Edit → "Local project folder"; the tool never reads or writes there, it only tells the assistant where to go.

| Tool | Answers |
|---|---|
| `list_tasks` | A client's to-do list, high priority first, filterable by status. |
| `get_task` | One task plus the site, tech stack, local folder and a ready-made brief for doing it. |
| `list_publish_queue` | Generated blog drafts, Google Business posts and social posts waiting for review. |
| `get_queue_item` | One item. A blog draft comes back as Markdown with frontmatter; `forAi` adds an enrichment brief. |

**Acting**

| Tool | Does |
|---|---|
| `run_agent` | Asks the agent to work on a site now. |
| `apply_fix` | Supplies the text for one queued fix. Validated against the same rules, written, then verified by reading the page back. |
| `revert_agent_action` | Undoes one change, restoring the previous value. |
| `update_task` | Sets a task's status. Done is logged and re-creates a recurring task, exactly like the Tasks page. Does not touch the live site. |
| `update_client_knowledge` | Records what you established about the business, attributed to whoever established it. |
| `log_client_research` | Notes what has already been looked into, so the next session does not repeat it. |
| `save_review_draft` | Stores a reply for a person to approve. Sends nothing. |
| `reply_to_review` | Publishes a reply on Google, under the business's name. Public, and cannot be withdrawn — only replaced. |

**Writing for the app**

| Tool | Does |
|---|---|
| `wait_for_ai_requests` | Waits for a page in the app to need something written, and returns the request. |
| `answer_ai_request` | Sends the finished text back to that page. |

The app has a "Use with Claude" page in its menu with things to ask, ready to
copy, and every tool grouped by job.

## Be the AI inside the app

The content briefs, title rewrites, summaries and assistant inside the app
need a model. Your chat app can be that model:

1. Connect it as above. A remote connection needs the full-access token.
2. Say "Be the AI behind my SEO tool" in it, or pick the
   `power-the-seo-tool` prompt. If it asks permission for the two tools
   above, choose to always allow them, or every answer waits for a click.
3. Use the app. A page that needs text waits while the chat writes it.

MCP only lets a chat app call this tool, never the reverse, so the chat has
to be open and waiting. If it is not, a saved key or Ollama is used, and
without one the page says how to start it. If an answer arrives after the
page gave up, it is kept for a day and shown when you press the button again.

Queued requests hold the full prompt and stay in this install's database only
until they are answered, a day at most.

## Two things it deliberately will not do

**It won't hand you a number without saying what it is.** Every rank
carries its source, because a Search Console position and a browser
scrape are different measurements. GSC is an impression-weighted average
across everyone who saw the result; a scrape is one position this server
was shown, once, from one location.

They must not be compared. If the two ends of a window came from
different sources, the movement is reported as `null` with a note saying
why — rather than a confident "up 6 places" that never happened. Audits
and AI checks carry the same treatment: how old, where from, and for AI
visibility whether the model actually *searched* or answered from
training memory.

The citation landscape applies the same rule harder. It counts **only**
answers where the model searched the web, because a memory answer
describes what that model absorbed in training — it is not evidence about
what AI search cites today, and averaging the two produces a number that
describes neither. It also states its sample size: a ranking drawn from
three answers is labelled as too small to call, rather than presented as
a share of voice.

**It won't let an assistant edit your site directly.** There is no
`set_title` tool. Changes go through `run_agent` and `apply_fix`, which
means your autonomy setting still decides what happens:

- **suggest** (the default) — changes are proposed for you to approve.
  Nothing is written to the live site.
- **apply_safe** — mechanical fixes apply automatically; judgement calls,
  including anything that edits article text, are queued for review.
- **apply_all** — everything applies, including content edits.

The response always states which level was in force and what it meant, so
`applied: 0` reads as "your settings said not to" rather than a fault.
Per-run and per-day caps, cooldowns and the recorded undo all still apply.

`apply_fix` is the one path where the words come from your assistant
rather than from this app's own model. It still has to pass the same
validation, and a replacement that breaks a rule is refused without
consuming the fix.

This is deliberate. A second permission system would be a second thing to
get wrong, on the one path that edits live websites.

## Security

The two transports have different exposure.

**stdio.** The client spawns the server as a local process — there is no
port and nothing listening. It runs as whoever owns the database file,
which is the person already allowed to read it.

**The remote endpoint** at `/api/mcp` exists so connectors and chat
clients can attach, and it is off until you generate a token. After that:

- every request needs an Authorization Bearer header; anything else gets
  a 401
- a read-only token reaches only the tools that read. The write tools are
  not listed to it and are refused if called by name anyway, so a token
  living in someone's connector settings cannot edit a live website
- requests are capped per token — 120 a minute, answered with a 429 and a
  Retry-After when exceeded. A person asking questions never meets it; a
  loop burning the property's 2,000 daily Search Console inspections does
- a browser request from another origin is refused, which the transport
  spec requires — otherwise a page you have open could reach a server
  running on your own machine
- it is only reachable from the internet if you expose it yourself, for
  example through a tunnel

There is no OAuth here. It is a static bearer token, so the 401 does not
advertise an authorization server that does not exist. Clients that can
send a header (Claude Code, Cursor, Claude Desktop) can connect; a client
that only offers an OAuth sign-in cannot. Treat the token like a
password: it is the only thing in front of an endpoint that can ask the
agent to run. Revoke it when you are done, and stop the tunnel.

## Troubleshooting

**"Server disconnected" straight away.** Usually cwd is wrong or
dependencies aren't installed. Run `pnpm install` in the repo, then
`pnpm test:mcp` to see the real error.

**503 from the remote endpoint.** No token has been generated yet —
Settings → AI connection.

**401 from the remote endpoint.** The token in your client's header does
not match the one stored here. Generating a new token invalidates the old
one.

**Errors mentioning a missing table.** Run `pnpm db:migrate`.

**`get_keyword_ideas` says the Google Ads add-on is not installed.** The
Ads client library pulls in `google-ads-node`, a 120 MB generated
protobuf bundle — a quarter of the prebuilt download — for an
integration that is gated behind three credentials most installs never
set. It is therefore an optional dependency and is left out of the
prebuilt installer. Add it with:

```bash
pnpm add google-ads-api
```

A normal `pnpm install` from the repository already includes it, so this
only affects the prebuilt download. Every other keyword tool is
unaffected: research without Ads runs on autocomplete, People Also Ask
and related searches, and needs no key at all.

**`get_keyword_ideas` says Google Ads is not connected.** Different
problem — the library is there, the credentials are not. Settings →
Google.

**Search Console tools return 403 "User does not have sufficient
permission".** The OAuth token is fine (that would be a 401); the
property string is not. The connected Google account cannot read the
property saved against that client — usually because the site is
verified as a *domain* property (`sc-domain:example.com`) while the
URL-prefix form (`https://example.com/`) was saved, or because a
different Google account is connected now. Settings → Health names the
client and the property it should be using, and `npx tsx
scripts/gsc-props-check.ts` prints the same from the terminal.

**Tools don't appear.** Restart the client — the server list is only read
at startup.

## Skills for Claude Code

`plugins/seo-tool/` is a Claude Code plugin holding six skills. They are
the difference between having tools and knowing what to do with them — each
one is a multi-step workflow over the tools above, not a single call:

| Skill | What it does |
|---|---|
| `seo-audit-report` | Write a plain-language account of where a site stands, from the crawl, the rankings, the AI-citation checks and the log of what has already been changed. |
| `seo-client-setup` | Establish what a client's business actually is and record it, so every later keyword, title and report is grounded in it instead of guessed at. |
| `seo-fix-pass` | Fix what the crawler found on a live site: draft the copy, apply it through the CMS, confirm it took effect, and undo anything that came out wrong. |
| `seo-keyword-plan` | Decide what a site should target, grounded in the words it uses for what it sells rather than in what its name sounds like. |
| `seo-ai-backend` | Do the writing for the app's own AI pages until told to stop. |
| `seo-task-runner` | Pick up a task from the to-do list, do it inside the client's own project folder, and mark it done. |

The skills are plain markdown under
`plugins/seo-tool/skills/<name>/SKILL.md`, so the quickest way to use one
is to open it and follow it, or paste it into a session.

**There is no one-command install yet.** The plugin carries a valid
`.claude-plugin/plugin.json`, but Claude Code installs plugins from a
marketplace and this repository has no marketplace manifest, so
`/plugin install` has nothing to resolve. That is a gap, not a
deliberate choice.

The plugin deliberately ships **no `mcp.json`**. Every install runs on its
own machine, port and token, so a committed config would be wrong for
everybody — Settings → MCP prints the exact command for yours. Connect the
server first, then ask for `list_clients` to check it answers.

`src/lib/mcp/skills.test.ts` fails the build if a skill references a tool
this server does not serve, which is the failure mode that would otherwise
leave an assistant confidently calling something that does not exist.
