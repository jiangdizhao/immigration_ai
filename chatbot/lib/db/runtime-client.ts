import "server-only";

import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";

type Database = ReturnType<typeof drizzle>;
type RuntimeDatabase = {
  identity: string;
  database: Database;
  client: ReturnType<typeof postgres>;
};
const runtime = globalThis as typeof globalThis & {
  immigrationAiRuntimeDatabase?: RuntimeDatabase;
};
let configured: RuntimeDatabase | undefined;
let lazyDatabase: Database | undefined;

function configuredDatabase(): Database {
  const connectionString = process.env.POSTGRES_URL?.trim();
  if (!connectionString) {
    throw new Error("POSTGRES_URL is not configured");
  }
  const identity = JSON.stringify([
    connectionString,
    process.env.PGHOST,
    process.env.PGPORT,
    process.env.PGUSERNAME ?? process.env.PGUSER,
  ]);
  const previous =
    process.env.NODE_ENV === "development"
      ? runtime.immigrationAiRuntimeDatabase
      : configured;
  if (previous?.identity === identity) {
    return previous.database;
  }
  const client = postgres(connectionString, {
    connection: { TimeZone: "UTC", application_name: "immigration-ai-chatbot" },
    idle_timeout: 30,
  });
  configured = { identity, client, database: drizzle(client) };
  if (process.env.NODE_ENV === "development") {
    // Route modules may be reloaded independently. Keep a single pool for the
    // same configured database across those reloads.
    runtime.immigrationAiRuntimeDatabase = configured;
  }
  if (previous) {
    previous.client.end({ timeout: 5 }).catch(() => undefined);
  }
  return configured.database;
}

/** Importing route modules does not initialize a DB client; the first DB operation does. */
export function getLazyDatabase(): Database {
  if (lazyDatabase) {
    return lazyDatabase;
  }
  lazyDatabase = new Proxy({} as Database, {
    get(_target, property) {
      const current = configuredDatabase();
      const value = Reflect.get(current, property, current) as unknown;
      return typeof value === "function" ? value.bind(current) : value;
    },
  });
  return lazyDatabase;
}

/**
 * Releases the lazily configured client. Used by scripts and integration tests
 * so a short-lived process can exit instead of keeping a pool connection open.
 */
export async function closeLazyDatabase(): Promise<void> {
  const current =
    process.env.NODE_ENV === "development"
      ? runtime.immigrationAiRuntimeDatabase
      : configured;
  if (!current) {
    return;
  }
  if (runtime.immigrationAiRuntimeDatabase === current) {
    runtime.immigrationAiRuntimeDatabase = undefined;
  }
  configured = undefined;
  lazyDatabase = undefined;
  await current.client.end();
}
