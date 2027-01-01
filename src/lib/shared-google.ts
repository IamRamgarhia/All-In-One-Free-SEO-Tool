/**
 * What of the workspace's Google account a person may use.
 *
 * One connection usually reaches every client's Search Console, Analytics
 * and Business Profile. Someone who sees only some clients may use only
 * what is saved on those. So they cannot save anything else there either:
 * that is for whoever sees every client.
 */

import { eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { isActionRequest } from "./action-guard";
import { scopedClientIds } from "./client-scope";
import { listGbpAccounts, listGbpLocations, type GbpLocation } from "./gbp-api";

export type GoogleLink = "gscProperty" | "ga4PropertyId" | "gbpLocationName";

export const NOT_YOURS =
  "That is not linked to one of your clients. Ask someone who sees every client to link it.";

/** Keeps what the person may use. For a list shown on a page. */
export async function ownLinks(link: GoogleLink): Promise<(value: string) => boolean> {
  const ids = await scopedClientIds();
  if (ids === null) return () => true;
  const rows = db
    .select({ value: clients[link] })
    .from(clients)
    .where(inArray(clients.id, ids))
    .all();
  const own = new Set(rows.map((r) => r.value));
  return (value) => own.has(value);
}

/** For a value sent to an action. Background jobs bring their own. */
export async function mayUseLink(link: GoogleLink, value: string): Promise<boolean> {
  return !(await isActionRequest()) || (await ownLinks(link))(value);
}

/**
 * The client a value is saved on, when it is exactly one. A tool run from
 * the general tools page belongs to nobody, and the whole team sees those.
 */
export async function clientOfLink(link: GoogleLink, value: string): Promise<number | undefined> {
  const rows = db.select({ id: clients.id }).from(clients).where(eq(clients[link], value)).all();
  return rows.length === 1 ? rows[0].id : undefined;
}

/** Every listing the client's Google account reaches: its own, or the shared one. */
export async function allListings(clientId: number): Promise<GbpLocation[]> {
  const found: GbpLocation[] = [];
  for (const account of await listGbpAccounts({ clientIdScope: clientId }))
    found.push(
      ...(await listGbpLocations({ accountName: account.name, clientIdScope: clientId })),
    );
  return found;
}

function hasOwnAccount(clientId: number): boolean {
  const client = db
    .select({ token: clients.googleRefreshToken })
    .from(clients)
    .where(eq(clients.id, clientId))
    .get();
  return Boolean(client?.token);
}

/** Of the listings just fetched for a client, those the person may choose for it. */
export async function choosable(
  clientId: number,
  listings: GbpLocation[],
): Promise<GbpLocation[]> {
  if (hasOwnAccount(clientId)) return listings;
  const own = await ownLinks("gbpLocationName");
  return listings.filter((l) => own(l.name));
}

/** May this person use the listing for the client, or save it there? */
export async function mayUseListing(clientId: number, name: string): Promise<boolean> {
  if (await mayUseLink("gbpLocationName", name)) return true;
  if (!hasOwnAccount(clientId)) return false;
  const reached = await allListings(clientId).catch(() => []);
  return reached.some((l) => l.name === name);
}
