import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import path from "node:path";
import * as schema from "./schema";

const dbPath = process.env.SEO_DB_PATH ?? path.join(process.cwd(), "data.db");

const sqlite = new Database(dbPath);
sqlite.pragma("journal_mode = WAL");
// Under WAL this cannot corrupt the file. A power cut can lose the last
// moments of writes, never damage older ones; an app crash loses nothing.
// Measured on Windows: 1.1 ms a save with FULL, 0.03 ms with NORMAL.
sqlite.pragma("synchronous = NORMAL");
sqlite.pragma("foreign_keys = ON");

export const db = drizzle(sqlite, { schema });
export { sqlite };
