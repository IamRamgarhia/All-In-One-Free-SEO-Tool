/**
 * How the MCP tools are presented to a person: by job, each with
 * something they could actually say.
 *
 * The tool list itself lives in server.ts. This only sorts it, and
 * tool-groups.test.ts fails if a tool is added there and not here.
 */
export type McpToolGroup = {
  id: string;
  title: string;
  blurb: string;
  /** Sentences to paste into a chat. */
  prompts: string[];
  tools: string[];
};

export const MCP_TOOL_GROUPS: McpToolGroup[] = [
  {
    id: "health",
    title: "Check a site",
    blurb: "Audit score, problems found and keyword positions.",
    prompts: [
      "List my SEO clients, then tell me what needs attention first and why.",
      "Go through the audit issues for one of my sites and explain the three that matter most in plain language.",
    ],
    tools: ["list_clients", "get_client_overview", "list_audit_issues", "get_keyword_rankings"],
  },
  {
    id: "search-console",
    title: "Google Search Console",
    blurb: "Needs Search Console access for that site.",
    prompts: [
      "Compare the last 28 days of search clicks with the 28 before, and tell me which pages lost the most.",
      "Check whether my most-seen pages are indexed, and group the problems by cause.",
    ],
    tools: ["inspect_url", "check_indexing", "compare_search_periods", "list_sitemaps"],
  },
  {
    id: "work",
    title: "Tasks and fixes",
    blurb: "Plan the work, fix a site and undo a change.",
    prompts: [
      "Show the open tasks for one of my sites and suggest an order to do them in.",
      "Show the fixes waiting for approval. Write the text for each one and show me before you apply anything.",
    ],
    tools: [
      "list_tasks",
      "get_task",
      "update_task",
      "list_proposed_fixes",
      "apply_fix",
      "revert_agent_action",
      "run_agent",
      "list_agent_actions",
      "get_recent_agent_runs",
      "list_publish_queue",
      "get_queue_item",
    ],
  },
  {
    id: "research",
    title: "Research and reviews",
    blurb: "Keyword ideas, AI search citations, what is known about a client, and review replies.",
    prompts: [
      "Which websites do AI assistants cite for my client's topics, and what do those pages do that ours don't?",
      "Draft replies to the reviews that still need one. Save them as drafts, don't post them.",
    ],
    tools: [
      "get_keyword_ideas",
      "get_ai_visibility",
      "get_citation_landscape",
      "get_client_knowledge",
      "update_client_knowledge",
      "log_client_research",
      "get_review_backlog",
      "save_review_draft",
      "reply_to_review",
    ],
  },
  {
    id: "engine",
    title: "Write for this app",
    blurb: "Lets your chat app do the writing for the AI pages in here.",
    prompts: ["Be the AI behind my SEO tool"],
    tools: ["wait_for_ai_requests", "answer_ai_request", "get_ai_usage"],
  },
];
