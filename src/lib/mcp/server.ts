/**
 * The MCP server: its tool list, and the dispatch that runs them.
 *
 * This lives in src/ rather than scripts/ because it has two callers now.
 * The stdio entry point (scripts/mcp-server.ts) serves local clients —
 * Claude Desktop, Claude Code, Cursor. The route at /api/mcp serves remote
 * ones — the claude.ai and ChatGPT connectors, which cannot spawn a local
 * process and speak Streamable HTTP instead.
 *
 * Both build the same server from the same list. Keeping a second copy of
 * twelve tool schemas in scripts/ would have been the seventh duplicated
 * list in this repo, and the one whose drift would show up as a tool that
 * silently does not exist over one transport.
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import {
  CallToolRequestSchema,
  GetPromptRequestSchema,
  ListPromptsRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

import {
  applyProposedFix,
  getAiVisibility,
  getCitationLandscape,
  getClientOverview,
  getKeywordRankings,
  getKeywordIdeas,
  getRecentAgentRuns,
  listAgentActions,
  listAuditIssues,
  listClients,
  listProposedFixes,
  getClientKnowledge,
  getReviewBacklog,
  replyToReview,
  saveReviewDraft,
  logClientResearch,
  revertAgentActionById,
  updateClientKnowledge,
  runAgent,
  checkIndexing,
  compareSearchPeriods,
  inspectUrl,
  listSitemaps,
  listTasks,
  getTask,
  updateTask,
  listPublishQueue,
  getQueueItem,
  getAiUsage,
  type McpToolResult,
} from "./tools";
import {
  answerAiRequest,
  waitForAiRequests,
  WORKER_PROMPT,
  WORKER_PROMPT_NAME,
} from "../mcp-ai/tools";
import { duringToolCall } from "../mcp-ai/queue";

/** What a handler may need beyond its arguments. */
type CallContext = { client: string; signal?: AbortSignal };
const clientIdArg = {
  type: "object" as const,
  properties: {
    clientId: { type: "number", description: "Which site. Get ids from list_clients." },
  },
  required: ["clientId"],
};

const TOOLS = [
  {
    name: "list_clients",
    description:
      "List the websites managed in this SEO tool, with their ids. Call this first — every other tool takes a clientId.",
    inputSchema: { type: "object" as const, properties: {} },
    handler: () => listClients(),
  },
  {
    name: "get_client_overview",
    description:
      "Health summary for one site: latest audit score, open issues by severity, how many keywords are tracked, and whether Search Console and a CMS are connected. Says plainly when there is no audit rather than implying health.",
    inputSchema: clientIdArg,
    handler: (a: { clientId: number }) => getClientOverview(a.clientId),
  },
  {
    name: "list_audit_issues",
    description:
      "Technical SEO problems found by the most recent crawl of a site. Rule-based findings from our own crawler, not model output. Filterable by severity and issue type.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        severity: {
          type: "string",
          enum: ["critical", "high", "medium", "low"],
        },
        type: { type: "string", description: 'Issue type, e.g. "missing_title".' },
        limit: { type: "number", description: "Default 50, max 200." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; severity?: string; type?: string; limit?: number }) =>
      listAuditIssues(a),
  },
  {
    name: "get_keyword_rankings",
    description:
      "Tracked keyword positions with movement over a window. Every row states its source — a Search Console average and a browser scrape are different measurements and must not be compared or averaged; movement is reported as null when the two ends of the window came from different sources.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        days: { type: "number", description: "Look-back window. Default 30." },
        limit: { type: "number", description: "Default 50, max 200." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; days?: number; limit?: number }) =>
      getKeywordRankings(a),
  },
  {
    name: "get_keyword_ideas",
    description:
      "Keyword ideas from Google Keyword Planner for a client's site and market, with real average monthly searches and competition, best demand with least competition first. Tracked keywords are left out. Needs Google Ads connected in Settings → Google; says so when it is not.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Default 30, max 100." },
        refresh: {
          type: "boolean",
          description: "Ask Google again instead of using the one-day cache.",
        },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: (a: { clientId: number; limit?: number; refresh?: boolean }) =>
      getKeywordIdeas(a),
  },
  {
    name: "get_ai_visibility",
    description:
      "Whether AI assistants cite this site for its tracked queries, and who they cite instead. Each check says whether the model actually searched the web ('live') or answered from training memory — only the former tells you anything about AI search today.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Default 40, max 100." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; limit?: number }) => getAiVisibility(a),
  },
  {
    name: "get_citation_landscape",
    description:
      "Which domains AI assistants cite for this site's tracked topics, ranked, with the site's own share. Answers 'who is being cited instead of me'. Counts only answers where the model actually searched the web, and states the sample size — a ranking drawn from three answers is labelled as such rather than presented as a share of voice.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Checks to aggregate. Default 300." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; limit?: number }) => getCitationLandscape(a),
  },
  {
    name: "list_agent_actions",
    description:
      "Changes the automated agent has made to a site, with before and after values, status, and whether each one can still be undone.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Default 30, max 100." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; limit?: number }) => listAgentActions(a),
  },
  {
    name: "get_recent_agent_runs",
    description: "Recent automated agent runs for a site, with their summaries.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Default 10, max 50." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; limit?: number }) => getRecentAgentRuns(a),
  },
  {
    name: "run_agent",
    description:
      "Ask the automated agent to work on a site now: find fixable problems, draft the fixes, and apply what the configured autonomy level permits. It cannot exceed that level from here — at the default 'suggest' setting nothing is written to the live site, and every applied change records an undo. The response states which level was in force and what that meant.",
    inputSchema: clientIdArg,
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: (a: { clientId: number }) => runAgent(a.clientId),
  },
  {
    name: "list_proposed_fixes",
    description:
      "Changes the agent has decided to make but has no wording for. Each one says what is wrong, why, the current value, and the rules your replacement must satisfy. Use this when the install has no AI key of its own: the agent decides WHAT to change from measurable audit findings, and you write the words. Run run_agent first if nothing is listed.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        limit: { type: "number", description: "Default 20, max 50." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; limit?: number }) => listProposedFixes(a),
  },
  {
    name: "apply_fix",
    description:
      "Apply wording you wrote to a fix from list_proposed_fixes. Your text is checked against the same rules the tool applies to its own drafts — a title still over the display limit is refused, whoever wrote it — then written to the site, read back to confirm it took effect, and recorded so it can be undone.",
    inputSchema: {
      type: "object" as const,
      properties: {
        fixId: { type: "number", description: "From list_proposed_fixes." },
        newValue: {
          type: "string",
          description: "The replacement text. For schema, a JSON-LD object as a string.",
        },
      },
      required: ["fixId", "newValue"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: (a: { fixId: number; newValue: string }) => applyProposedFix(a),
  },
  {
    name: "revert_agent_action",
    description:
      "Undo one change the agent made, restoring the previous value on the live site. Use list_agent_actions to find the id and to check it is still reversible.",
    inputSchema: {
      type: "object" as const,
      properties: {
        actionId: { type: "number", description: "From list_agent_actions." },
      },
      required: ["actionId"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: (a: { actionId: number }) => revertAgentActionById(a.actionId),
  },
  {
    name: "get_client_knowledge",
    description:
      "What is known about this business: what it sells, who it sells to, which pages matter, and what has already been looked into. Every part says where it came from — confirmed by a person, or read off the site — because a guess and a stated fact must not be treated alike. Call this before writing any copy or proposing keywords for a client.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number", description: "Which site. Get ids from list_clients." },
        researchLimit: { type: "number", description: "Log entries to return. Default 20, max 50." },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: true },
    handler: (a: { clientId: number; researchLimit?: number }) => getClientKnowledge(a),
  },
  {
    name: "update_client_knowledge",
    description:
      "Record what you established about the business, so the next session does not work it out again. Writes only the half a person owns — a scheduled crawl of the site can never overwrite it. Omitted fields are left alone; pass null to clear one. Write what you confirmed, not what you assumed.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        businessOverview: {
          type: "string",
          description: "What the business does, in a sentence or two.",
        },
        audience: { type: "string", description: "Who it sells to." },
        notes: { type: "string", description: "Anything else that should not be re-derived." },
        keyPages: {
          type: "array",
          description: "Pages that matter, and why.",
          items: {
            type: "object",
            properties: { url: { type: "string" }, why: { type: "string" } },
            required: ["url"],
          },
        },
        by: { type: "string", description: "Who is writing this. Defaults to 'mcp'." },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    handler: (a: Parameters<typeof updateClientKnowledge>[0]) => updateClientKnowledge(a),
  },
  {
    name: "log_client_research",
    description:
      "Note that something has been looked into, in one line, with what it concluded. Read back by get_client_knowledge. Three sessions asking the same question about the same client will otherwise re-run the same crawl and the same AI calls, and on an install with a spend cap that is the cap gone on work already done.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        summary: {
          type: "string",
          description: "What was looked into and what it concluded. One line.",
        },
        by: { type: "string", description: "Who looked. Defaults to 'mcp'." },
      },
      required: ["clientId", "summary"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: (a: { clientId: number; summary: string; by?: string }) =>
      logClientResearch(a),
  },
  {
    name: "get_review_backlog",
    description:
      "Reviews on this client's Google Business Profile and which still need an answer, worst-rated first. Reads what has been pulled and stored, not Google — so it is the same queue the app shows, and it says plainly when nothing has ever been pulled. Distinguishes replies this tool sent from replies typed into Google's own app.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number", description: "Which site. Get ids from list_clients." },
        filter: {
          type: "string",
          enum: ["unanswered", "drafted", "answered", "all"],
          description: "Default 'unanswered'.",
        },
        limit: { type: "number", description: "Default 20, max 100." },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: true },
    handler: (a: {
      clientId: number;
      filter?: "unanswered" | "drafted" | "answered" | "all";
      limit?: number;
    }) => getReviewBacklog(a),
  },
  {
    name: "save_review_draft",
    description:
      "Store a reply for a person to read before it goes anywhere. Sends nothing. Use this rather than reply_to_review whenever you have not been asked to publish — a reply on Google is under the business's name and cannot be withdrawn.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        reviewId: { type: "string", description: "From get_review_backlog." },
        text: { type: "string", description: "The reply. Under 80 words." },
      },
      required: ["clientId", "reviewId", "text"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: (a: { clientId: number; reviewId: string; text: string }) =>
      saveReviewDraft(a),
  },
  {
    name: "reply_to_review",
    description:
      "Publish a reply to one review. It appears on Google immediately, under the business's name, and cannot be withdrawn — only replaced. Ask the user before calling this. Never promise refunds, discounts or compensation, and never dispute the reviewer's account of what happened.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        reviewId: { type: "string", description: "From get_review_backlog." },
        text: { type: "string", description: "The reply. Under 80 words." },
      },
      required: ["clientId", "reviewId", "text"],
    },
    annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
    handler: (a: { clientId: number; reviewId: string; text: string }) =>
      replyToReview(a),
  },
  {
    name: "inspect_url",
    description:
      "Google's index record for one URL on this client's site, from Search Console's URL Inspection API: whether it is indexed and why not, the canonical Google chose versus the one the page declares, robots.txt and fetch state, rich result issues, and the last crawl. It is Google's record from its last crawl, not a live test — a fix made today shows only after Google recrawls. Needs a connected Search Console property.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number", description: "Which site. Get ids from list_clients." },
        url: {
          type: "string",
          description: "Full URL, inside the client's Search Console property.",
        },
      },
      required: ["clientId", "url"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: (a: { clientId: number; url: string }) => inspectUrl(a),
  },
  {
    name: "check_indexing",
    description:
      "Inspect the pages Google shows most for this client (top by Search Console impressions over 30 days) and sort them into indexed, not indexed, blocked by robots.txt, noindex, fetch problems, and pages where Google chose a different canonical from the declared one. Each page uses one of the property's 2,000 daily URL inspections.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number", description: "Which site. Get ids from list_clients." },
        limit: { type: "number", description: "Pages to inspect. Default 10, max 20." },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: (a: { clientId: number; limit?: number }) => checkIndexing(a),
  },
  {
    name: "compare_search_periods",
    description:
      "Clicks, impressions, CTR and average position for two back-to-back periods from Search Console, plus the queries or pages that gained and lost the most clicks. Both periods end on the newest day Search Console has finished counting, so a day still being processed never shows up as a drop.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number", description: "Which site. Get ids from list_clients." },
        days: { type: "number", description: "Length of each period. Default 28, max 180." },
        dimension: {
          type: "string",
          enum: ["query", "page"],
          description: "Compare by query or by page. Default 'query'.",
        },
        limit: { type: "number", description: "Gainers and losers to return. Default 10, max 50." },
      },
      required: ["clientId"],
    },
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: (a: {
      clientId: number;
      days?: number;
      dimension?: "query" | "page";
      limit?: number;
    }) => compareSearchPeriods(a),
  },
  {
    name: "list_sitemaps",
    description:
      "Sitemaps submitted in Search Console for this client: when Google last read each one, its errors and warnings, and how many URLs it submits. Google's API no longer reports how many sitemap URLs are indexed, so this does not either — use check_indexing for that. This install cannot submit sitemaps; its Google connection is read-only.",
    inputSchema: clientIdArg,
    annotations: { readOnlyHint: true, openWorldHint: true },
    handler: (a: { clientId: number }) => listSitemaps(a),
  },
  {
    name: "list_tasks",
    description:
      "Tasks on a client's to-do list, high priority first. Filter by status (todo, in_progress, done, skipped). The result includes the client's local project folder when one is set, so you know where the work happens.",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        status: { type: "string", enum: ["todo", "in_progress", "done", "skipped"] },
        limit: { type: "number", description: "Default 30, max 100." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; status?: string; limit?: number }) => listTasks(a),
  },
  {
    name: "get_task",
    description:
      "One task in full, plus the client's site, tech stack and local project folder, and a ready-made brief for doing it. Read the brief, work in the client's folder, then call update_task. Where the brief lists file locations for a stack, they are typical places to look, not facts about this project.",
    inputSchema: {
      type: "object" as const,
      properties: { taskId: { type: "number", description: "From list_tasks." } },
      required: ["taskId"],
    },
    handler: (a: { taskId: number }) => getTask(a.taskId),
  },
  {
    name: "update_task",
    description:
      "Set a task's status (todo, in_progress, done, skipped). Marking it done is recorded in the activity log, and a recurring task gets its next instance, exactly as on the Tasks page. Does not change the live website.",
    inputSchema: {
      type: "object" as const,
      properties: {
        taskId: { type: "number", description: "From list_tasks." },
        status: { type: "string", enum: ["todo", "in_progress", "done", "skipped"] },
      },
      required: ["taskId", "status"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    handler: (a: { taskId: number; status: string }) => updateTask(a),
  },
  {
    name: "list_publish_queue",
    description:
      "AI-generated items waiting in the review queue for a client (blog drafts, Google Business posts, social posts), newest first. Filter by status (pending_review, approved, published, skipped, failed) or kind (blog_draft, gbp_post, social_post, internal_checklist).",
    inputSchema: {
      type: "object" as const,
      properties: {
        clientId: { type: "number" },
        status: {
          type: "string",
          enum: ["pending_review", "approved", "published", "skipped", "failed"],
        },
        kind: {
          type: "string",
          enum: ["blog_draft", "gbp_post", "social_post", "internal_checklist"],
        },
        limit: { type: "number", description: "Default 20, max 100." },
      },
      required: ["clientId"],
    },
    handler: (a: { clientId: number; status?: string; kind?: string; limit?: number }) =>
      listPublishQueue(a),
  },
  {
    name: "get_queue_item",
    description:
      "One queue item. A blog draft comes back as a Markdown file with frontmatter (title, description, slug, date, keywords), ready to drop into an Astro or Next.js content folder. With forAi, a brief is embedded as an HTML comment telling you how to enrich the article; follow it and keep the keywords.",
    inputSchema: {
      type: "object" as const,
      properties: {
        itemId: { type: "number", description: "From list_publish_queue." },
        forAi: { type: "boolean", description: "Blog drafts only: include the enrichment brief." },
      },
      required: ["itemId"],
    },
    handler: (a: { itemId: number; forAi?: boolean }) => getQueueItem(a),
  },
  {
    name: "get_ai_usage",
    description:
      "What this install has spent on AI and where it went: totals for the window, today, and the calendar month against the spend cap, broken down by feature, provider, model and client, plus a per-day series. Costs come from this install's own ledger, priced at the time of each call — not from the provider's billing. Failed calls are reported separately, because a provider that stopped working is the usual reason a feature looks dead.",
    inputSchema: {
      type: "object" as const,
      properties: {
        windowDays: {
          type: "number",
          description: "Days to summarise. Default 30, min 1, max 365.",
        },
      },
    },
    handler: (a: { windowDays?: number }) => getAiUsage(a),
  },
  {
    name: "wait_for_ai_requests",
    description:
      "Be the AI behind this app. Its pages (content briefs, title rewrites, summaries, the assistant) queue their writing here; this waits for some and returns it. Do each request, send the result with answer_ai_request, then call this again, and keep going until the user says stop. Use it when the user asks you to power, run or be the AI for the SEO tool.",
    inputSchema: {
      type: "object" as const,
      properties: {
        waitSeconds: {
          type: "number",
          description: "How long to wait when nothing is queued. Default 50, max 240.",
        },
        max: { type: "number", description: "Most requests to take at once. Default 3, max 5." },
      },
    },
    // Takes work off the queue, so it is not a lookup, and a read-only
    // connection could not answer what it took.
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: (a: { waitSeconds?: number; max?: number }, ctx: CallContext) =>
      waitForAiRequests(a, ctx.signal),
  },
  {
    name: "answer_ai_request",
    description:
      "Send back the finished text for one request from wait_for_ai_requests. It appears on the page that asked. Only the text the instructions asked for, with no preamble.",
    inputSchema: {
      type: "object" as const,
      properties: {
        id: { type: "number", description: "From wait_for_ai_requests." },
        text: { type: "string", description: "The finished text, exactly as it should be used." },
      },
      required: ["id", "text"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: (a: { id: number; text: string }, ctx: CallContext) =>
      answerAiRequest(a, ctx.client),
  },
];

/**
 * What each tool does to the world, for clients that gate on it.
 *
 * Everything here reads unless it says otherwise, so a tool that omits
 * `annotations` is declaring itself a lookup. Several say otherwise:
 * `run_agent` and `apply_fix` change a live website,
 * `revert_agent_action` changes it back and `reply_to_review` posts in
 * public; `update_client_knowledge`, `save_review_draft`,
 * `log_client_research`, `update_task` and the two AI-request tools write
 * to this install. An assistant deciding whether
 * to ask permission has no way to tell those from a lookup unless we say
 * so, and "rewrote the homepage title without asking" is not a mistake
 * worth finding out about afterwards.
 *
 * `destructiveHint` is true only where the change overwrites something
 * that was there. An undo is recorded for every one of them, which makes
 * them reversible, not harmless.
 */
const DEFAULT_ANNOTATIONS = { readOnlyHint: true } as const;

/** Tool names and schemas, without the handlers. */
export const MCP_TOOL_LIST = TOOLS.map((t) => ({
  name: t.name,
  description: t.description,
  inputSchema: t.inputSchema,
  annotations: t.annotations ?? DEFAULT_ANNOTATIONS,
}));

/**
 * What a connection is allowed to do.
 *
 * The remote endpoint issues two tokens. A read-only one is for the case
 * the endpoint exists for — asking questions from a chat — and cannot
 * reach anything that writes, including `run_agent`. stdio is always
 * full: spawning the process already proves you own the machine.
 */
export type McpScope = "full" | "read_only";

/**
 * The tools a read-only connection may see, derived from the annotations
 * rather than listed again here. A second list is how a write tool added
 * later ends up quietly readable — every such pair in this repo had
 * already drifted by the time anyone checked.
 */
export const READ_ONLY_TOOLS = MCP_TOOL_LIST.filter(
  (t) => t.annotations.readOnlyHint !== false,
);

const READ_ONLY_NAMES = new Set(READ_ONLY_TOOLS.map((t) => t.name));

/**
 * A configured server, ready to connect to any transport.
 *
 * A fresh instance per call: the Streamable HTTP transport is per-session,
 * and sharing one Server across concurrent sessions would cross their
 * request handlers.
 */
/**
 * Notes that a client actually used the server, whatever transport it
 * came in on.
 *
 * This is what the "connected" badge in Settings reads. It lived only in
 * the HTTP route at first, which meant a Claude Desktop or Cursor setup —
 * stdio, a child process that never touches /api/mcp — left the badge
 * reading "waiting for your chat app" forever while working perfectly.
 * The badge would have been wrong for the most common way to connect.
 *
 * Best-effort and silent: a failed write must never break a tool call,
 * and on stdio it must never write to stdout, which is the protocol
 * channel.
 */
async function noteContact(source: string): Promise<void> {
  try {
    const { setSetting } = await import("../settings-store");
    await setSetting("mcp.last_seen_at", new Date().toISOString());
    await setSetting("mcp.last_client", source);
  } catch {
    // Nothing to do, and nowhere safe to say so.
  }
}

/**
 * @param source How this server was reached, shown in Settings —
 *   e.g. "stdio (Claude Desktop / Cursor)" or a remote client's
 *   user-agent.
 */
export function createMcpServer(source = "unknown", scope: McpScope = "full"): Server {
  const server = new Server(
    { name: "seo-tool", version: "0.1.0" },
    { capabilities: { tools: {}, prompts: {} } },
  );
  const visibleTools = scope === "read_only" ? READ_ONLY_TOOLS : MCP_TOOL_LIST;

  /**
   * Who is on the other end, in the client's own words.
   *
   * MCP clients identify themselves in `initialize`, so ask rather than
   * label by transport. "stdio (Claude Desktop / Cursor)" was true but
   * useless: it could not tell a real chat app from a test script that
   * happened to run, which is exactly the question the badge is asked.
   * Falls back to the transport when a client sends nothing.
   */
  function who(): string {
    const info = server.getClientVersion();
    if (!info?.name) return source;
    return info.version ? `${info.name} ${info.version}` : info.name;
  }

  server.setRequestHandler(ListToolsRequestSchema, async () => {
    // Listing tools is the first thing every client does after the
    // handshake, so this is the earliest honest evidence of a connection.
    void noteContact(who());
    return { tools: visibleTools };
  });

  // One-click start for apps that show prompts in a menu. A read-only
  // connection cannot do the work, so it is not offered there.
  server.setRequestHandler(ListPromptsRequestSchema, async () => ({
    prompts:
      scope === "read_only"
        ? []
        : [
            {
              name: WORKER_PROMPT_NAME,
              description: "Do the writing for the SEO tool's own pages.",
            },
          ],
  }));
  server.setRequestHandler(GetPromptRequestSchema, async (req) => {
    if (req.params.name !== WORKER_PROMPT_NAME) {
      throw new Error(`No such prompt: ${req.params.name}`);
    }
    return {
      messages: [
        { role: "user" as const, content: { type: "text" as const, text: WORKER_PROMPT } },
      ],
    };
  });

  server.setRequestHandler(CallToolRequestSchema, async (req, extra) => {
    void noteContact(who());
    // Checked on the call as well as hidden from the list: a client that
    // remembers a tool name from a full connection, or guesses one, must
    // not get through on a read-only token.
    if (scope === "read_only" && !READ_ONLY_NAMES.has(req.params.name)) {
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `${req.params.name} changes something, and this connection uses a read-only token. Reconnect with the full token from Settings → AI connection if that is what you intend.`,
          },
        ],
      };
    }
    const tool = TOOLS.find((t) => t.name === req.params.name);
    if (!tool) {
      return {
        isError: true,
        content: [
          { type: "text" as const, text: `No such tool: ${req.params.name}` },
        ],
      };
    }

    let result: McpToolResult & {
      images?: { mimeType: string; base64: string }[];
    };
    try {
      result = await duringToolCall(() =>
        tool.handler((req.params.arguments ?? {}) as never, {
          client: who(),
          signal: extra.signal,
        }),
      );
    } catch (err) {
      // A thrown error must come back as a readable message, not as a
      // dead connection. The commonest cause is an unmigrated or missing
      // database, which is worth saying out loud.
      const message = (err as Error).message ?? String(err);
      return {
        isError: true,
        content: [
          {
            type: "text" as const,
            text: `The SEO tool couldn't answer that: ${message}

If this mentions a missing table, run "pnpm db:migrate" in the tool's directory.`,
          },
        ],
      };
    }

    if (!result.ok) {
      return {
        isError: true,
        content: [{ type: "text" as const, text: result.error }],
      };
    }
    return {
      content: [
        { type: "text" as const, text: JSON.stringify(result.data, null, 2) },
        ...(result.images ?? []).map((i) => ({
          type: "image" as const,
          data: i.base64,
          mimeType: i.mimeType,
        })),
      ],
    };
  });

  return server;
}
