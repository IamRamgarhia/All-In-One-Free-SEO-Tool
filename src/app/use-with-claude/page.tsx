import Link from "next/link";
import { ChevronDown, MessageSquare } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { buttonVariants } from "@/components/ui/button";
import { CopyLine } from "@/components/ui/copy-line";
import { getAiAvailability } from "@/lib/ai-availability";
import { MCP_TOOL_LIST, READ_ONLY_TOOLS } from "@/lib/mcp/server";
import { MCP_TOOL_GROUPS } from "@/lib/mcp/tool-groups";
import { WorkerStatus } from "../settings/worker-status";

export const dynamic = "force-dynamic";
export const metadata = { title: "Use with Claude · SEO Tool" };

/**
 * What a connected chat app can do, as things to say rather than as a
 * list of function names.
 *
 * The MCP tools had no page of their own: Settings showed thirty names in
 * monospace and nothing told you what to type. The names are still here,
 * folded, because they are what a permission prompt will show.
 */
export default async function UseWithClaudePage() {
  const ai = await getAiAvailability().catch(() => null);
  const connected = Boolean(ai?.hasSubscription || ai?.listening);
  const readOnly = new Set<string>(READ_ONLY_TOOLS.map((t) => t.name));
  const byName = new Map<string, string>(
    MCP_TOOL_LIST.map((t) => [t.name, t.description]),
  );

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader
        title="Use with Claude"
        description="Connect your Claude app, or another chat app that supports MCP, and ask about your sites in plain words. It uses the plan you already pay for."
        icon={MessageSquare}
        actions={
          <Link
            href="/settings#ai"
            className={buttonVariants({ variant: connected ? "outline" : "default", size: "sm" })}
          >
            {connected ? "Connection settings" : "Connect a chat app"}
          </Link>
        }
      />

      <p className="flex items-center gap-2 text-sm">
        <span
          aria-hidden
          className={`size-2 rounded-full ${connected ? "bg-primary" : "border border-muted-foreground"}`}
        />
        {connected
          ? `Connected${ai?.client ? `: ${ai.client}` : ""}`
          : "No chat app has connected in the last 30 days"}
      </p>

      <WorkerStatus listening={Boolean(ai?.listening)} connected={connected} />

      {MCP_TOOL_GROUPS.filter((g) => g.id !== "engine").map((g) => (
        <section key={g.id} className="space-y-3">
          <div>
            <h2 className="text-base font-semibold">{g.title}</h2>
            <p className="text-sm text-muted-foreground">{g.blurb}</p>
          </div>
          <div className="space-y-2">
            {g.prompts.map((p) => (
              <CopyLine key={p} text={p} />
            ))}
          </div>
        </section>
      ))}

      <details className="group rounded-xl border border-border">
        <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-sm font-medium [&::-webkit-details-marker]:hidden">
          <span>
            All {MCP_TOOL_LIST.length} tools your chat app can call
            <span className="ml-2 font-normal text-muted-foreground">
              {MCP_TOOL_LIST.length - READ_ONLY_TOOLS.length} of them can change something
            </span>
          </span>
          <ChevronDown className="size-4 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="space-y-5 border-t border-border p-4">
          {MCP_TOOL_GROUPS.map((g) => (
            <div key={g.id}>
              <h3 className="text-sm font-medium">{g.title}</h3>
              <dl className="mt-2 divide-y divide-border">
                {g.tools.map((name) => (
                  <div key={name} className="py-2">
                    <dt className="flex flex-wrap items-center gap-2 font-mono text-xs">
                      {name}
                      {!readOnly.has(name) && (
                        <span className="rounded border border-border px-1.5 py-0.5 font-sans text-[11px] text-muted-foreground">
                          makes changes
                        </span>
                      )}
                    </dt>
                    <dd className="mt-1 text-xs leading-relaxed text-muted-foreground">
                      {byName.get(name)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
          ))}
        </div>
      </details>
    </div>
  );
}
