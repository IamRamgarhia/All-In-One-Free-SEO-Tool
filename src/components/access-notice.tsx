/** Says why a tool is not shown to this person, or will not run for them. */
export function AccessNotice({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="glass-apple rounded-xl p-4 text-sm text-muted-foreground">
      {title && <h2 className="mb-1 font-medium text-foreground">{title}</h2>}
      <p>{children}</p>
    </section>
  );
}
