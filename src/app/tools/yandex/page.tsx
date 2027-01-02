export const dynamic = "force-dynamic";

import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { AccessNotice } from "@/components/access-notice";
import { maySeeSettings } from "@/lib/auth";
import { seesEveryClient } from "@/lib/client-scope";
import { EVERY_CLIENT_ONLY } from "@/lib/workspace-key";
import { getYandexToken } from "@/lib/yandex-webmaster";
import { disconnectYandex } from "./actions";
import { YandexConnectForm } from "./connect-form";
import { YandexTool } from "./yandex-tool";

export default async function YandexToolPage() {
  const allowed = await seesEveryClient();
  const connected = allowed && (await getYandexToken()) !== null;
  const mayChangeKey = await maySeeSettings();

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Yandex Webmaster"
        description="How your site does in Yandex search: queries, clicks, pages in search, problems and sitemaps. These are Yandex's own figures and are never mixed with Google's."
        icon={Search}
        accent="cyan"
      />
      {!allowed ? (
        <AccessNotice>{EVERY_CLIENT_ONLY}</AccessNotice>
      ) : connected ? (
        <>
          <YandexTool />
          {mayChangeKey && (
            <form action={disconnectYandex}>
              <button
                type="submit"
                className="text-xs text-muted-foreground hover:text-rose-600 hover:underline dark:hover:text-rose-300"
              >
                Disconnect Yandex
              </button>
            </form>
          )}
        </>
      ) : mayChangeKey ? (
        <YandexConnectForm />
      ) : (
        <AccessNotice>
          Yandex is not connected yet. Only the workspace owner can connect it.
        </AccessNotice>
      )}
    </div>
  );
}
