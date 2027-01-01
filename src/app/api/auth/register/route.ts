import { NextResponse } from "next/server";
import { isCrossSiteRequest } from "@/lib/admin-auth";
import { accountsEnabled, issueSession, registerUser } from "@/lib/auth";
import { acceptInvite } from "@/lib/invites";
import { passedWorkspacePassword } from "@/lib/workspace-password";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { eq } from "drizzle-orm";

export const dynamic = "force-dynamic";

/**
 * Creates an account, in exactly two situations:
 *
 *   - no accounts exist yet → whoever registers becomes the owner; when
 *     APP_PASSWORD is set, only after signing in with it
 *   - a valid invite token is presented → they get the invited role
 *
 * Anything else is refused. Without that rule this endpoint would be an
 * open door on every deployed instance, since it has to be reachable
 * without a session to be usable at all.
 */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => null)) as {
    email?: string;
    password?: string;
    name?: string;
    token?: string;
  } | null;

  const password = body?.password ?? "";

  if (body?.token) {
    const result = await acceptInvite({
      token: body.token,
      password,
      name: body.name,
    });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    const user = db.select().from(users).where(eq(users.id, result.userId)).get();
    if (user) await issueSession(user);
    return NextResponse.json({ ok: true });
  }

  // On an open install nothing else stands between a page the user
  // happens to visit and this route: it could post here from their own
  // browser and own the install. Invites carry their own secret.
  if (isCrossSiteRequest(req)) {
    return NextResponse.json(
      { error: "Create the owner account from the app itself." },
      { status: 403 },
    );
  }

  if (accountsEnabled()) {
    return NextResponse.json(
      {
        error:
          "This instance already has accounts. Ask the owner for an invite link.",
      },
      { status: 403 },
    );
  }

  if (!(await passedWorkspacePassword())) {
    return NextResponse.json(
      {
        error:
          "Sign in with the workspace password first, then create the owner account.",
      },
      { status: 401 },
    );
  }

  const result = await registerUser({
    email: body?.email ?? "",
    password,
    name: body?.name,
  });
  if (!result.ok) {
    return NextResponse.json({ error: result.error }, { status: 400 });
  }

  await issueSession(result.user);
  return NextResponse.json({ ok: true });
}
