import { pgTable, text, timestamp, uuid, jsonb, integer, serial, numeric } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { workflowsTable } from "./workflows";
import { workflowVersionsTable } from "./workflowVersions";

export type RunEventData = Record<string, unknown>;

export const runsTable = pgTable("runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  workflowId: uuid("workflow_id").notNull().references(() => workflowsTable.id, { onDelete: "cascade" }),
  userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("running"),
  input: text("input").notNull().default(""),
  output: text("output"),
  error: text("error"),
  triggeredBy: text("triggered_by").notNull().default("manual"),
  triggerId: uuid("trigger_id"),
  // Snapshot the run executed against. Null = ran against live draft (manual
  // runs from the studio). Set = ran against this immutable workflow_versions row.
  // FK with ON DELETE SET NULL: we never want to lose run history just because
  // a version row was pruned. The runStarter snapshots the graph into events
  // anyway, so the row is still meaningful without the version pointer.
  versionId: uuid("version_id").references(() => workflowVersionsTable.id, { onDelete: "set null" }),
  forkedFromRunId: uuid("forked_from_run_id"),
  shareToken: text("share_token").unique(),
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  costUsd: numeric("cost_usd", { precision: 10, scale: 6 }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  finishedAt: timestamp("finished_at", { mode: "date" }),
});

export const runEventsTable = pgTable("run_events", {
  id: serial("id").primaryKey(),
  runId: uuid("run_id").notNull().references(() => runsTable.id, { onDelete: "cascade" }),
  seq: integer("seq").notNull(),
  type: text("type").notNull(),
  nodeId: text("node_id"),
  data: jsonb("data").$type<RunEventData>().notNull().default({}),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});

export type Run = typeof runsTable.$inferSelect;
export type RunEvent = typeof runEventsTable.$inferSelect;
