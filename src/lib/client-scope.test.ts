import { expect, it, vi } from "vitest";
import { clients } from "@/db/schema";

const auth = vi.hoisted(() => ({
  accounts: true,
  user: null as { id: number; role: string } | null,
}));
vi.mock("./auth", () => ({
  accountsEnabled: () => auth.accounts,
  currentUser: async () => auth.user,
  seesAllClients: (role: string) => role === "owner",
  visibleClientIds: () => [7],
}));
// Outside a render React's cache() does not remember, so each call is fresh.
const { canAccessClient, clientScope, exportScope } = await import("./client-scope");
const exported = () => exportScope(clients.id, new Request("http://localhost/x.csv"));

it("shows nothing when accounts exist and the session is no longer valid", async () => {
  // The proxy checks only the cookie's signature, so a deactivated member
  // still gets here. Having no user used to mean "see every client".
  expect(await canAccessClient(7)).toBe(false);
  expect(await clientScope()).toBeDefined();
  expect(await exported()).toBeDefined();
});

it("keeps solo installs, owners and members as they were", async () => {
  auth.user = { id: 1, role: "member" };
  expect([await canAccessClient(7), await canAccessClient(8)]).toEqual([true, false]);
  auth.user = { id: 1, role: "owner" };
  expect(await canAccessClient(8)).toBe(true);
  auth.accounts = false;
  auth.user = null;
  expect(await canAccessClient(8)).toBe(true);
  expect(await exported()).toBeUndefined();
});
