/**
 * Redirect to a page of this app, whatever address the browser used.
 *
 * `request.url` and `nextUrl.origin` hold the address the server is bound
 * to. In Docker that is 0.0.0.0, which no other computer can open, so the
 * Location is left relative for the browser to resolve.
 */
export function relativeRedirect(path: string): Response {
  return new Response(null, { status: 307, headers: { Location: path } });
}
