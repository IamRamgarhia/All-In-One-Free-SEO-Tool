/**
 * May this person connect a Google account?
 *
 * Asked before sending them to Google and again when Google sends them
 * back, because that second address can be opened on its own. Returns why
 * not, or null. `guardAdminRequest` does not fit: it refuses a visit that
 * comes from another site, and coming back from Google is one.
 *
 * Without `clientId` the connection is the whole workspace's.
 */

import { accountsEnabled, canEdit, canManageSettings, canSeeClient, currentUser } from "./auth";

export async function googleConnectProblem(clientId: number | null): Promise<string | null> {
  if (!accountsEnabled()) return null;
  const me = await currentUser();
  if (!me) return "Sign in first.";
  if (clientId === null) {
    return canManageSettings(me.role)
      ? null
      : "Only the workspace owner can connect the shared Google account.";
  }
  if (!canEdit(me.role)) return "You have read-only access.";
  // Same wording as a missing client: don't confirm that it exists.
  return (await canSeeClient(me, clientId)) ? null : "Client not found.";
}
