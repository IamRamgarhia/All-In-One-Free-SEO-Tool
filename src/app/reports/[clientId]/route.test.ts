import { beforeEach, expect, it, vi } from "vitest";
import { db } from "@/db/client";
import { clients } from "@/db/schema";

vi.mock("@/lib/client-scope", () => ({ canAccessClient: async () => true }));
vi.mock("@/lib/report-generator", () => ({
  generateReportPdf: async () => Buffer.from("%PDF"),
}));

import { GET } from "./route";

let id: number;
beforeEach(() => {
  id = db.insert(clients).values({ name: "A", url: "https://a.example" }).returning().get().id;
});

it("sends a report without branding to an address the browser can open", async () => {
  // What Next passes when the server is bound to every interface.
  const res = await GET(
    new Request(`http://0.0.0.0:3000/reports/${id}?template=ceo`),
    { params: Promise.resolve({ clientId: String(id) }) },
  );
  expect(res.status).toBe(307);
  expect(res.headers.get("location")).toBe(
    `/clients/${id}?branding-needed=1&template=ceo`,
  );
});
