import { AccessNotice } from "@/components/access-notice";
import { mayEdit } from "@/lib/auth";

/**
 * Nearly every tool does work, and `guardAction("edit")` refuses that to a
 * viewer. Said once here, above the tool, rather than in each of them. Next
 * keeps a layout between its pages, so a changed role shows after a reload.
 */
export default async function ToolsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  if (await mayEdit()) return <>{children}</>;
  return (
    <div className="space-y-6">
      <div className="mx-auto max-w-5xl">
        <AccessNotice>
          You have read-only access. You can look around, but most tools will
          not run for you.
        </AccessNotice>
      </div>
      {children}
    </div>
  );
}
