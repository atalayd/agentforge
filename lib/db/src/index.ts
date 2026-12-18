import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePg } from "drizzle-orm/node-postgres";
import { migrate as migratePg } from "drizzle-orm/node-postgres/migrator";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import pg from "pg";
import * as schema from "./schema";

// The server is bundled into artifacts/api-server/dist and tests run from
// source, so paths are resolved from the workspace root rather than from
// this file or the current directory.
function findRepoRoot(start: string): string {
  let dir = start;
  while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
    const parent = path.dirname(dir);
    if (parent === dir) return process.cwd();
    dir = parent;
  }
  return dir;
}

const repoRoot = findRepoRoot(path.dirname(fileURLToPath(import.meta.url)));
const migrationsFolder = path.join(repoRoot, "lib", "db", "drizzle");

export type DatabaseMode = "postgres" | "embedded";
export const databaseMode: DatabaseMode = process.env.DATABASE_URL ? "postgres" : "embedded";

// "memory://" keeps the embedded database in RAM (used by the tests).
const embeddedDataDir =
  process.env.AGENTFORGE_DATA_DIR ?? path.join(repoRoot, ".local", "pglite");

type Db = PgDatabase<PgQueryResultHKT, typeof schema>;

function connect(): { db: Db; migrate: () => Promise<void>; close: () => Promise<void> } {
  if (databaseMode === "postgres") {
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
    const pgDb = drizzlePg(pool, { schema });
    return {
      db: pgDb,
      migrate: () => migratePg(pgDb, { migrationsFolder }),
      close: () => pool.end(),
    };
  }
  if (!embeddedDataDir.startsWith("memory://")) {
    fs.mkdirSync(embeddedDataDir, { recursive: true });
  }
  const client = new PGlite(embeddedDataDir);
  const liteDb = drizzlePglite({ client, schema });
  return {
    db: liteDb,
    migrate: () => migratePglite(liteDb, { migrationsFolder }),
    close: () => client.close(),
  };
}

const connection = connect();

export const db: Db = connection.db;

/** Creates or updates the tables. Call once before serving requests. */
export function migrateDatabase(): Promise<void> {
  return connection.migrate();
}

export function closeDatabase(): Promise<void> {
  return connection.close();
}

export function describeDatabase(): string {
  return databaseMode === "postgres" ? "Postgres (DATABASE_URL)" : `embedded PGlite at ${embeddedDataDir}`;
}

export * from "./schema";
