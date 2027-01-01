/** Google is connected, but nothing it reaches is this person's to use. */
export function NothingLinked({ what }: { what: string }) {
  return (
    <div className="glass-apple rounded-2xl p-5 text-sm text-muted-foreground">
      None of your clients has a {what} linked yet. Ask someone who sees every
      client to link it.
    </div>
  );
}
