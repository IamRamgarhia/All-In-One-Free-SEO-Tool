export const dynamic = "force-dynamic";

import { Search } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { getYandexToken } from "@/lib/yandex-webmaster";
import { disconnectYandex } from "./actions";
import { YandexConnectForm } from "./connect-form";
import { YandexTool } from "./yandex-tool";

export default async function YandexToolPage() {
  const connected = (await getYandexToken()) !== null;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="Yandex Webmaster"
        description="How your site does in Yandex search: queries, clicks, pages in search, problems and sitemaps. These are Yandex's own figures and are never mixed with Google's."
        icon={Search}
        accent="cyan"
      />
      {connected ? (
        <>
          <YandexTool />
          <form action={disconnectYandex}>
            <button
              type="submit"
              className="text-xs text-muted-foreground hover:text-rose-600 hover:underline dark:hover:text-rose-300"
            >
              Disconnect Yandex
            </button>
          </form>
        </>
      ) : (
        <YandexConnectForm />
      )}
    </div>
  );
}
