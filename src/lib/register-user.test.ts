import { expect, it } from "vitest";
import { db } from "@/db/client";
import { users } from "@/db/schema";
import { registerUser } from "./auth";

it("makes only one owner when two people register at the same moment", async () => {
  const password = "a long enough passphrase";
  const results = await Promise.all([
    registerUser({ email: "a@example.com", password }),
    registerUser({ email: "b@example.com", password }),
  ]);

  expect(results.filter((r) => r.ok)).toHaveLength(1);
  expect(db.select().from(users).all().map((u) => u.role)).toEqual(["owner"]);
});
