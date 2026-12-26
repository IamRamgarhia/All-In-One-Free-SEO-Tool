"use client";

import { useActionState, useState } from "react";
import { connectYandex, type ConnectState } from "./actions";

const REDIRECT = "https://oauth.yandex.ru/verification_code";
const input =
  "h-9 w-full rounded-md border border-white/10 bg-card/60 px-3 text-sm focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/40";
const link = "text-cyan-700 underline underline-offset-2 dark:text-cyan-300";

export function YandexConnectForm() {
  const [state, action, pending] = useActionState<ConnectState, FormData>(
    connectYandex,
    null,
  );
  const [clientId, setClientId] = useState("");
  const id = clientId.trim();

  return (
    <section className="glass-apple rounded-2xl p-5">
      <h2 className="text-base font-semibold">Connect Yandex Webmaster</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Free, and read-only. Your site has to be verified in Yandex Webmaster first.
      </p>
      <ol className="mt-3 list-decimal space-y-3 pl-5 text-sm text-muted-foreground">
        <li>
          <a href="https://oauth.yandex.ru/client/new" target="_blank" rel="noreferrer" className={link}>
            Create an app at Yandex
          </a>
          . Choose web services, set the redirect address to{" "}
          <code className="break-all rounded bg-muted px-1 text-xs text-foreground">{REDIRECT}</code>,
          and tick only the <code className="rounded bg-muted px-1 text-xs text-foreground">webmaster:hostinfo</code>{" "}
          permission.
        </li>
        <li>
          <label className="block space-y-1">
            <span>Paste the ClientID it gives you:</span>
            <input
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="ClientID"
              className={input}
            />
          </label>
        </li>
        <li>
          {id ? (
            <a
              href={`https://oauth.yandex.ru/authorize?response_type=token&client_id=${encodeURIComponent(id)}`}
              target="_blank"
              rel="noreferrer"
              className={link}
            >
              Get your token
            </a>
          ) : (
            "Get your token (the link appears once the ClientID is filled in)"
          )}
          , signed in as the person who manages the site in Yandex Webmaster.
        </li>
        <li>
          <form action={action} className="space-y-2">
            <label className="block space-y-1">
              <span>Paste the token, or the whole address of the page that shows it:</span>
              <input name="token" type="password" required autoComplete="off" className={input} />
            </label>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex h-9 items-center rounded-md bg-cyan-500/15 px-4 text-xs font-medium text-cyan-700 ring-1 ring-inset ring-cyan-500/30 hover:bg-cyan-500/25 disabled:opacity-50 dark:text-cyan-300"
            >
              {pending ? "Saving…" : "Connect"}
            </button>
            {state?.error && (
              <p role="alert" className="text-xs text-rose-600 dark:text-rose-300">{state.error}</p>
            )}
          </form>
        </li>
      </ol>
      <p className="mt-3 text-xs text-muted-foreground">
        The token is stored encrypted on this computer and lasts about six months.
      </p>
    </section>
  );
}
