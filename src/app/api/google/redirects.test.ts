import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { GET as auth } from "./auth/route";
import { GET as callback } from "./callback/route";

// What Next passes when the server is bound to every interface.
const at = (path: string) => new NextRequest(`http://0.0.0.0:3000${path}`);

it("comes back from Google to an address the browser can open", async () => {
  const start = await auth(at("/api/google/auth"));
  expect(start.headers.get("location")).toBe("/settings/google?error=no-credentials");

  const end = await callback(at("/api/google/callback?error=access_denied"));
  expect(end.headers.get("location")).toBe("/settings/google?error=access_denied");
});
