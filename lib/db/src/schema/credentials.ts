import { pgTable, text, timestamp, uuid, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

/**
 * Supported credential kinds. Add new ones here when you add a new
 * integration. The `kind` is what links a tool node config back to the
 * credential it should use.
 */
export const CREDENTIAL_KINDS = [
  "slack_webhook",
  "openai_api_key",
  "github_token",
  "generic_api_key",
] as const;
export type CredentialKind = (typeof CREDENTIAL_KINDS)[number];

export const credentialsTable = pgTable("credentials", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  kind: text("kind").notNull(),
  /** AES-256-GCM ciphertext, base64-encoded as `nonce|tag|ciphertext`. */
  encryptedSecret: text("encrypted_secret").notNull(),
  /** Non-secret hints (e.g. webhook hostname, channel default). NEVER store the secret here. */
  meta: jsonb("meta").$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const insertCredentialSchema = createInsertSchema(credentialsTable).omit({
  id: true,
  userId: true,
  encryptedSecret: true,
  createdAt: true,
  updatedAt: true,
}).extend({
  /** Plaintext secret submitted by the user — encrypted server-side, never persisted raw. */
  secret: z.string().min(1).max(8192),
  kind: z.enum(CREDENTIAL_KINDS),
});

export type Credential = typeof credentialsTable.$inferSelect;
export type InsertCredential = z.infer<typeof insertCredentialSchema>;
