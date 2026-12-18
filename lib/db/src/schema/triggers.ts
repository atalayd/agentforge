import { pgTable, text, timestamp, uuid, boolean, jsonb } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { workflowsTable } from "./workflows";

export const TRIGGER_KINDS = ["webhook", "cron"] as const;
export type TriggerKind = (typeof TRIGGER_KINDS)[number];

export type TriggerDelivery = {
  receivedAt: string;
  source: "webhook" | "cron";
  // Subset of useful headers (content-type, user-agent, x-* keys); never the
  // raw cookie/auth headers.
  headers?: Record<string, string>;
  // Truncated to ~2KB at write time.
  body?: string;
  runId?: string | null;
  status: "accepted" | "rejected";
  error?: string | null;
};

export const workflowTriggersTable = pgTable("workflow_triggers", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowId: uuid("workflow_id")
    .notNull()
    .references(() => workflowsTable.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name").notNull().default(""),
  enabled: boolean("enabled").notNull().default(true),
  // For webhook: the path token. For cron: also generated for unique addressing.
  secret: text("secret").notNull().unique(),
  // cron-only: standard 5-field cron expression in UTC.
  cronExpression: text("cron_expression"),
  // cron-only: default input passed to the workflow on each fire.
  defaultInput: text("default_input").notNull().default(""),
  lastFiredAt: timestamp("last_fired_at", { mode: "date" }),
  lastRunId: uuid("last_run_id"),
  // Ring-buffer of the most recent N webhook deliveries (or cron fires) for
  // this trigger. Capped server-side at 10 to avoid unbounded growth. Each
  // entry: { receivedAt, headers (subset), body (truncated), runId, status,
  // error }. Solves the "why isn't my webhook firing?" debugging gap without
  // an external integration.
  recentDeliveries: jsonb("recent_deliveries")
    .$type<TriggerDelivery[]>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const insertTriggerSchema = createInsertSchema(workflowTriggersTable).omit({
  id: true,
  userId: true,
  secret: true,
  lastFiredAt: true,
  lastRunId: true,
  createdAt: true,
  updatedAt: true,
});

export type WorkflowTrigger = typeof workflowTriggersTable.$inferSelect;
export type InsertWorkflowTrigger = z.infer<typeof insertTriggerSchema>;
