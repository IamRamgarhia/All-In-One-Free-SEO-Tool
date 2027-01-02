import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { auditIssues, audits, chatConversations, clients, tasks } from "@/db/schema";

let mine = 0;
vi.mock("./action-guard", () => ({
  guardAction: async (_need: string, clientId?: number | null) => {
    if (clientId != null && clientId !== mine) throw new Error("Client not found.");
  },
}));
const { guardRow } = await import("./guard-row");

const made: Record<string, { task: number; issue: number }> = {};
beforeEach(() => {
  db.delete(clients).run();
  for (const name of ["mine", "theirs"]) {
    const client = db.insert(clients).values({ name, url: "https://a.example" }).returning().get();
    if (name === "mine") mine = client.id;
    const audit = db.insert(audits).values({ clientId: client.id }).returning().get();
    made[name] = {
      task: db.insert(tasks).values({ clientId: client.id, title: "t" }).returning().get().id,
      issue: db.insert(auditIssues)
        .values({ auditId: audit.id, type: "x", severity: "low", message: "m", url: "https://a.example" })
        .returning().get().id,
    };
  }
});

it("allows the user's own rows and refuses another client's", async () => {
  await guardRow("edit", tasks, made.mine.task);
  await expect(guardRow("edit", tasks, made.theirs.task)).rejects.toThrow("Client not found.");
  // One of somebody else's in a bulk action refuses the whole of it.
  await expect(guardRow("edit", tasks, [made.mine.task, made.theirs.task])).rejects.toThrow();
});

it("finds the client through the audit of an issue", async () => {
  await guardRow("edit", auditIssues, made.mine.issue);
  await expect(guardRow("edit", auditIssues, made.theirs.issue)).rejects.toThrow();
});

it("reads an id sent as text, which the database would match too", async () => {
  await expect(guardRow("edit", tasks, String(made.theirs.task))).rejects.toThrow();
  await expect(guardRow("edit", tasks, [String(made.theirs.task)])).rejects.toThrow();
});

it("leaves missing ids and rows without a client to the action", async () => {
  const chat = db.insert(chatConversations).values({ kind: "seo_chat", title: "c" }).returning().get();
  await guardRow("read", chatConversations, chat.id);
  for (const id of [999_999, null, undefined, "", "abc", []]) await guardRow("edit", tasks, id);
});
