import { cookies } from "next/headers";
import { expectedToken } from "@/lib/password-token";
import { timingSafeEqual } from "@/lib/secure-compare";

/**
 * May this visitor create the first owner account?
 *
 * The proxy lets /register and /api/auth/register through without the
 * password. Without this check, anyone who could reach a
 * password-protected install could become its owner, and accounts then
 * retire the shared password.
 * True when no APP_PASSWORD is set.
 */
export async function passedWorkspacePassword(): Promise<boolean> {
  const required = process.env.APP_PASSWORD;
  if (!required) return true;
  const cookie = (await cookies()).get("stb_auth")?.value ?? "";
  return timingSafeEqual(cookie, await expectedToken(required));
}
