import { expect, it } from "vitest";
import { db } from "@/db/client";
import { clients } from "@/db/schema";
import { generateReportPdf } from "./report-generator";
import { deleteSetting, setSetting } from "./settings-store";

const pages = (pdf: Buffer) => pdf.toString("latin1").match(/\/Type \/Page\b(?!s)/g)?.length;

it("prints the agency's name on the cover, not on a page of its own", async () => {
  const { id } = db.insert(clients).values({ name: "A", url: "https://a.example" }).returning().get();
  await deleteSetting("brand.name");
  const plain = pages(await generateReportPdf(id, "executive"));
  await setSetting("brand.name", "Agency");
  expect(pages(await generateReportPdf(id, "executive"))).toBe(plain);
});

it("keeps the cover on one page when the client's name takes two lines", async () => {
  const report = async (name: string) => {
    const { id } = db.insert(clients).values({ name, url: "https://a.example" }).returning().get();
    return pages(await generateReportPdf(id, "executive"));
  };
  expect(await report("Association for Sustainable Development Romania")).toBe(
    await report("A"),
  );
});
