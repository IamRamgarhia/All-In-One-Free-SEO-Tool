import { assertClientParam } from "@/lib/client-scope";

/**
 * A layout that does nothing but refuse requests for clients the signed-in
 * user isn't assigned to.
 *
 * It answers 404, and that is all it can do: Next renders a page alongside
 * its layout, so the refused answer would still carry the page's content.
 * Each page therefore calls `assertClientParam` itself before it reads
 * anything, and client-scope.test.ts fails if one does not.
 *
 * Re-exported by a one-line `layout.tsx` in every per-client route
 * segment (the `c/[clientId]` folders, plus `clients/[id]`). Next.js has
 * no way to express one layout across sibling route trees, so the
 * one-liners are the cost of the guarantee.
 */
export default async function ClientScopeLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ clientId?: string; id?: string }>;
}) {
  const p = await params;
  await assertClientParam(p.clientId ?? p.id);
  return <>{children}</>;
}
