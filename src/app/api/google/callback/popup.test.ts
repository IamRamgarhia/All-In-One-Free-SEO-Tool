import { NextRequest } from "next/server";
import { expect, it } from "vitest";
import { GET } from "./route";

it("shows the error from the address as text, never as markup", async () => {
  const error = `<img src=x onerror="alert(1)">&lt;`;
  const res = await GET(
    new NextRequest(
      `http://localhost:3000/api/google/callback?state=popup%7Cx&error=${encodeURIComponent(error)}`,
    ),
  );
  const html = await res.text();
  expect(html).not.toContain("<img");
  expect(html).toContain(`&lt;img src=x onerror="alert(1)">&amp;lt;`);
});
