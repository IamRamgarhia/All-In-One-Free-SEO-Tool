import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import {
  exchangeCodeForTokens,
  fetchGoogleUserEmail,
  getGoogleClientCredentials,
  resolveRedirectUri,
} from "@/lib/google-oauth";
import { relativeRedirect } from "@/lib/relative-redirect";
import { googleConnectProblem } from "@/lib/google-connect-access";
import { readSignInState } from "@/lib/google-sign-in-state";
import { setSetting } from "@/lib/settings-store";
import { encrypt } from "@/lib/crypto";
import { logActivity } from "@/lib/activity";
import { db } from "@/db/client";
import { clients } from "@/db/schema";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  const state = req.nextUrl.searchParams.get("state") ?? "";
  // Only how the answer looks, so it is read before the state is checked.
  const isPopup = state.startsWith("popup|");

  const toSettings = (result: Record<string, string>) =>
    relativeRedirect(`/settings/google?${new URLSearchParams(result)}`);

  function popupResponse(payload: {
    ok: boolean;
    email?: string | null;
    error?: string;
  }) {
    // Render a tiny HTML page that postMessages the parent and closes itself.
    const safe = JSON.stringify(payload).replace(/</g, "\\u003c");
    // The error can come straight from the address, so anyone can write it.
    const reason = (payload.error ?? "unknown")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;");
    return new NextResponse(
      `<!doctype html><html><head><meta charset="utf-8"><title>Google ${
        payload.ok ? "connected" : "connection failed"
      }</title></head><body style="background:#0c0d12;color:#fff;font-family:system-ui,sans-serif;padding:24px;text-align:center"><p>${
        payload.ok
          ? "Connected. You can close this window."
          : "Connection failed: " + reason
      }</p><script>(function(){try{if(window.opener){window.opener.postMessage(${safe},"*");}}catch(e){}setTimeout(function(){window.close();},400);})();</script></body></html>`,
      { status: 200, headers: { "content-type": "text/html; charset=utf-8" } },
    );
  }

  if (error) {
    if (isPopup) return popupResponse({ ok: false, error });
    return toSettings({ error });
  }
  if (!code) {
    if (isPopup) return popupResponse({ ok: false, error: "missing-code" });
    return toSettings({ error: "missing-code" });
  }

  // Before the code is exchanged, so a refused visit changes nothing.
  const signIn = await readSignInState(state);
  if (!signIn) {
    const msg = "This sign-in was not started here, or it took over an hour. Please try again.";
    if (isPopup) return popupResponse({ ok: false, error: msg });
    return new NextResponse(msg, { status: 403 });
  }
  const { clientId: targetClientId, ads: isAds } = signIn;
  const problem = await googleConnectProblem(isAds ? null : targetClientId);
  if (problem) {
    if (isPopup) return popupResponse({ ok: false, error: problem });
    return new NextResponse(problem, { status: 403 });
  }

  const creds = await getGoogleClientCredentials();
  if (!creds) {
    if (isPopup) return popupResponse({ ok: false, error: "no-credentials" });
    return toSettings({ error: "no-credentials" });
  }

  // MUST match the URI sent in the auth-init route AND shown to the
  // user on /settings/google. Uses x-forwarded-* headers when present
  // so behind-proxy installs work.
  const redirectUri = resolveRedirectUri(req);

  let tokens;
  try {
    tokens = await exchangeCodeForTokens({
      code,
      clientId: creds.clientId,
      clientSecret: creds.clientSecret,
      redirectUri,
    });
  } catch (err) {
    const msg = `exchange-failed: ${(err as Error).message}`;
    if (isPopup) return popupResponse({ ok: false, error: msg });
    return toSettings({ error: msg });
  }

  if (!tokens.refresh_token) {
    const msg =
      "no-refresh-token: revoke this app's access at https://myaccount.google.com/permissions and try again";
    if (isPopup) return popupResponse({ ok: false, error: msg });
    return toSettings({ error: msg });
  }

  // Google Ads has its own sign-in: keep its token apart from the Search
  // Console one, and leave that connection as it was.
  if (isAds) {
    await setSetting("google_ads.refresh_token", encrypt(tokens.refresh_token));
    await logActivity({
      kind: "google.connected",
      message: "Connected Google Ads (Keyword Planner).",
      level: "success",
    });
    if (isPopup) return popupResponse({ ok: true, email: null });
    return toSettings({ ads: "connected" });
  }

  const expiresAt = Date.now() + tokens.expires_in * 1000;

  // Best-effort email lookup so we can show "Connected as foo@gmail.com"
  let email: string | null = null;
  try {
    email = await fetchGoogleUserEmail(tokens.access_token);
  } catch {
    // ignore
  }

  if (targetClientId) {
    // Persist tokens against this specific client (per-client OAuth).
    // Tokens encrypted at rest — see lib/crypto.ts.
    await db
      .update(clients)
      .set({
        googleRefreshToken: encrypt(tokens.refresh_token),
        googleAccessToken: encrypt(tokens.access_token),
        googleAccessTokenExpiresAt: expiresAt,
        googleConnectedEmail: email,
      })
      .where(eq(clients.id, targetClientId));

    await logActivity({
      kind: "google.connected",
      message: `Connected per-client Google account${email ? ` (${email})` : ""} for client #${targetClientId}.`,
      level: "success",
      clientId: targetClientId,
    });

    if (isPopup) return popupResponse({ ok: true, email });
    return relativeRedirect(`/clients/${targetClientId}?google-connected=1`);
  }

  // Workspace-wide tokens — encrypted at rest. See lib/crypto.ts.
  await Promise.all([
    setSetting("google.refresh_token", encrypt(tokens.refresh_token)),
    setSetting("google.access_token", encrypt(tokens.access_token)),
    setSetting("google.access_token_expires_at", expiresAt),
  ]);
  if (email) await setSetting("google.connected_email", email);

  // Refresh the gmail-scope cache so the outreach banner disappears
  // immediately if the user just granted the gmail.readonly scope.
  try {
    const { refreshGmailScopeCache } = await import("@/lib/gmail-scope");
    await refreshGmailScopeCache();
  } catch {
    // ignore — banner will refresh on its own 12h cache cycle
  }

  await logActivity({
    kind: "google.connected",
    message: `Connected Google account${email ? ` (${email})` : ""} for GSC + GA4 access.`,
    level: "success",
  });

  if (isPopup) return popupResponse({ ok: true, email });
  return toSettings({ connected: "1" });
}
