export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import { and, asc, count, desc, eq, getTableColumns } from "drizzle-orm";
import { Link2, ExternalLink, FileDown } from "lucide-react";
import { db } from "@/db/client";
import { backlinks, clients } from "@/db/schema";
import { PageHeader } from "@/components/shell/page-header";
import { ClientToolHeader } from "@/components/shell/client-tool-grid";
import { AddBacklinkForm } from "@/app/backlinks/add-form";
import { LogLinkForm } from "@/app/backlinks/log-link-form";
import { setBacklinkStatus, deleteBacklink } from "@/app/backlinks/actions";
import { ClientInfoCard } from "@/components/client-info-card";
import { EmptyState } from "@/components/ui/empty-state";
import { clientScope } from "@/lib/client-scope";
import { BingBacklinkImport } from "@/app/backlinks/bing-import";
import { getBingApiKey } from "@/lib/bing-webmaster";
import { missedUnseen } from "@/lib/lost-link-check";

const STATUSES = ["active", "lost", "disavow"] as const;
const STATUS_LABELS = { active: "Active", lost: "Lost", disavow: "Disavowed" };
/** An import can bring thousands of links. */
const PAGE_SIZE = 100;

const statusTone: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30",
  lost: "bg-amber-500/15 text-amber-300 ring-amber-500/30",
  disavow: "bg-rose-500/15 text-rose-300 ring-rose-500/30",
};

function DAPill({ da }: { da: number | null }) {
  if (da === null)
    return <span className="text-xs text-muted-foreground">—</span>;
  let tone = "bg-rose-500/10 text-rose-300 ring-rose-500/20";
  if (da >= 70) tone = "bg-emerald-500/10 text-emerald-300 ring-emerald-500/20";
  else if (da >= 40) tone = "bg-amber-500/10 text-amber-300 ring-amber-500/20";
  else if (da >= 20) tone = "bg-cyan-500/10 text-cyan-300 ring-cyan-500/20";
  return (
    <span
      className={`inline-flex h-6 min-w-[2.5rem] items-center justify-center rounded-md px-1.5 text-xs font-bold ring-1 ring-inset ${tone}`}
    >
      {da}
    </span>
  );
}

export default async function PerClientBacklinksPage({
  params,
  searchParams,
}: {
  params: Promise<{ clientId: string }>;
  searchParams?: Promise<{ status?: string; page?: string; embed?: string }>;
}) {
  const { clientId: cidStr } = await params;
  const clientId = Number(cidStr);
  if (!Number.isFinite(clientId)) notFound();

  const [client] = await db
    .select()
    .from(clients)
    .where(eq(clients.id, clientId))
    .limit(1);
  if (!client) notFound();

  const allClients = await db
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(await clientScope())
    .orderBy(asc(clients.name));

  const summary = { active: 0, lost: 0, disavow: 0 };
  const counts = await db
    .select({ status: backlinks.status, n: count() })
    .from(backlinks)
    .where(eq(backlinks.clientId, clientId))
    .groupBy(backlinks.status);
  for (const c of counts) summary[c.status] = c.n;
  const total = summary.active + summary.lost + summary.disavow;

  const query = (await searchParams) ?? {};
  const status = STATUSES.find((s) => s === query.status);
  const listed = status ? summary[status] : total;
  const lastPage = Math.max(1, Math.ceil(listed / PAGE_SIZE));
  const asked = Number(query.page);
  const page = Number.isInteger(asked) ? Math.min(Math.max(asked, 1), lastPage) : 1;
  const firstRow = (page - 1) * PAGE_SIZE;

  const rows = await db
    .select({ ...getTableColumns(backlinks), neverFound: missedUnseen })
    .from(backlinks)
    .where(
      and(eq(backlinks.clientId, clientId), status && eq(backlinks.status, status)),
    )
    // Lost links start with those that advice and reports count.
    // By id too: an import saves all its links in the same second.
    .orderBy(
      ...(status === "lost" ? [asc(missedUnseen)] : []),
      desc(backlinks.firstSeen),
      desc(backlinks.id),
    )
    .limit(PAGE_SIZE)
    .offset(firstRow);

  const listHref = (to: { status?: string; page?: number }) => {
    const q = new URLSearchParams();
    if (to.status) q.set("status", to.status);
    if (to.page && to.page > 1) q.set("page", String(to.page));
    if (query.embed === "1") q.set("embed", "1");
    // To the table: three forms stand above it.
    return `/backlinks/c/${clientId}${q.size > 0 ? `?${q}` : ""}#links`;
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6">
      <ClientToolHeader
        current={{
          id: client.id,
          name: client.name,
          url: client.url,
          logoUrl: client.logoUrl,
        }}
        allClients={allClients}
        basePath="/backlinks/c"
        toolLabel="Backlinks"
        icon={Link2}
      />

      <PageHeader
        title={`Backlinks · ${client.name}`}
        description="Track inbound links. Mark lost or disavow, then export a disavow file for Google Search Console."
        icon={Link2}
        accent="emerald"
        actions={
          summary.disavow > 0 ? (
            <Link
              href={`/backlinks/disavow.txt?clientId=${client.id}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-sm hover:bg-white/10"
            >
              <FileDown className="size-3.5" />
              Disavow file ({summary.disavow})
            </Link>
          ) : undefined
        }
      />

      <ClientInfoCard
        info={{
          name: client.name,
          url: client.url,
          email: client.email,
          phone: client.phone,
          address: client.address,
          description: client.description,
          city: client.city,
          country: client.country,
          businessType: client.businessType,
          shortDescription: client.description?.split(".")[0] ?? null,
        }}
      />

      <BingBacklinkImport
        clientId={client.id}
        hasKey={(await getBingApiKey()) !== null}
      />

      <LogLinkForm clientId={client.id} defaultTargetUrl={client.url} />

      <AddBacklinkForm clients={[{ id: client.id, name: client.name }]} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Tile label="Active" value={summary.active} tone="emerald" />
        <Tile label="Lost" value={summary.lost} tone="amber" />
        <Tile label="Disavowed" value={summary.disavow} tone="rose" />
      </div>

      {total === 0 ? (
        <div className="glass-apple relative overflow-hidden rounded-2xl">
          <EmptyState
            icon={Link2}
            title="No backlinks tracked yet"
            body="Add some above, connect Google Search Console for auto-pull, or use the Ahrefs WMT CSV import for fuller coverage."
            primary={{ href: "/settings/google", label: "Connect GSC" }}
            secondary={{ href: "/backlinks", label: "Ahrefs WMT import" }}
          />
        </div>
      ) : (
        <section
          id="links"
          className="scroll-mt-20 overflow-hidden rounded-2xl border border-white/5 bg-card/40 backdrop-blur-md"
        >
          <nav
            aria-label="Filter by status"
            className="flex flex-wrap gap-1.5 border-b border-white/5 px-5 py-3"
          >
            {([undefined, ...STATUSES] as const).map((s) => (
              <Link
                key={s ?? "all"}
                href={listHref({ status: s })}
                aria-current={s === status ? "true" : undefined}
                className={`rounded-full px-2.5 py-1 text-[11px] ring-1 ring-inset transition-colors ${
                  s === status
                    ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/30"
                    : "bg-white/5 text-muted-foreground ring-white/10 hover:bg-white/10"
                }`}
              >
                {`${s ? STATUS_LABELS[s] : "All"} (${s ? summary[s] : total})`}
              </Link>
            ))}
          </nav>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/5 text-[11px] uppercase tracking-wider text-muted-foreground">
                <th className="px-5 py-3 text-left font-medium">Source</th>
                <th className="px-3 py-3 text-left font-medium">Anchor</th>
                <th className="px-3 py-3 text-center font-medium">DA</th>
                <th className="px-3 py-3 text-left font-medium">Status</th>
                <th className="px-3 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {rows.length === 0 && status && (
                <tr>
                  <td colSpan={5} className="px-5 py-8 text-center text-muted-foreground">
                    {`No ${STATUS_LABELS[status].toLowerCase()} links.`}
                  </td>
                </tr>
              )}
              {rows.map((b) => {
                const removeAction = deleteBacklink.bind(null, b.id);
                return (
                  <tr
                    key={b.id}
                    className="transition-colors hover:bg-white/[0.03]"
                  >
                    <td className="px-5 py-3">
                      <a
                        href={b.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-medium hover:underline"
                      >
                        {b.sourceDomain}
                        <ExternalLink className="size-3 text-muted-foreground" />
                      </a>
                      {b.notes && (
                        <div className="mt-0.5 text-xs text-muted-foreground">
                          {b.notes}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-xs text-muted-foreground">
                      {b.anchorText ?? "—"}
                    </td>
                    <td className="px-3 py-3 text-center">
                      <DAPill da={b.domainAuthority ?? null} />
                    </td>
                    <td className="px-3 py-3">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${statusTone[b.status]}`}
                      >
                        {b.status}
                      </span>
                      {b.status === "lost" && Boolean(b.neverFound) && (
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          never found by our check
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      <div className="inline-flex gap-1">
                        {STATUSES
                          .filter((s) => s !== b.status)
                          .map((s) => {
                            const action = setBacklinkStatus.bind(null, b.id, s);
                            return (
                              <form key={s} action={action}>
                                <button
                                  type="submit"
                                  className="rounded-md bg-white/5 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-white/10 hover:text-foreground"
                                >
                                  → {s}
                                </button>
                              </form>
                            );
                          })}
                        <form action={removeAction}>
                          <button
                            type="submit"
                            className="rounded-md bg-white/5 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            remove
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {lastPage > 1 && (
            <nav
              aria-label="Pages of links"
              className="flex items-center justify-between border-t border-white/5 px-5 py-3 text-xs text-muted-foreground"
            >
              <span>{`${firstRow + 1}–${firstRow + rows.length} of ${listed}`}</span>
              <span className="flex gap-4">
                {page > 1 && (
                  <Link href={listHref({ status, page: page - 1 })} className="hover:text-foreground">
                    Previous
                  </Link>
                )}
                {page < lastPage && (
                  <Link href={listHref({ status, page: page + 1 })} className="hover:text-foreground">
                    Next
                  </Link>
                )}
              </span>
            </nav>
          )}
        </section>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "emerald" | "amber" | "rose";
}) {
  const cls = {
    emerald: "text-gradient-emerald",
    amber: "text-gradient-amber",
    rose: "text-gradient-rose",
  }[tone];
  return (
    <div className="glass-apple relative overflow-hidden rounded-xl p-4">
      <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
        {label}
      </div>
      <div className={`mt-1 text-3xl font-semibold tabular-nums ${cls}`}>
        {value}
      </div>
    </div>
  );
}
