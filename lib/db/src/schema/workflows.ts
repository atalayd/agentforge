import { pgTable, text, timestamp, uuid, jsonb, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";
import { workflowVersionsTable } from "./workflowVersions";

export type WorkflowNode = {
  id: string;
  type: "input" | "output" | "orchestrator" | "agent" | "tool";
  position: { x: number; y: number };
  data: {
    label?: string;
    agentId?: string | null;
    tool?: string | null;
    maxIterations?: number;
    config?: Record<string, unknown>;
  };
};

export type WorkflowEdge = {
  id: string;
  source: string;
  target: string;
  label?: string;
};

export type WorkflowGraph = {
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
};

export const workflowsTable = pgTable("workflows", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  graph: jsonb("graph").$type<WorkflowGraph>().notNull().default({ nodes: [], edges: [] }),
  // Free-form labels for filtering on the workflows list. Persisted as a JSONB
  // string array (vs Postgres text[]) because drizzle-zod handles jsonb cleanly
  // and we never query *into* tags — they're filtered client-side after the
  // (already-tiny) per-user workflow list lands. Default [] keeps existing rows
  // valid without a migration.
  tags: jsonb("tags").$type<string[]>().notNull().default([]),
  // Pointer to the active workflow_versions row. Null means "never published".
  // Triggered runs (cron/webhook) refuse to fire until this is set; manual
  // runs default to the live draft graph above.
  // FK is intentionally ON DELETE SET NULL: when a workflow is deleted, its
  // versions are cascade-deleted, but if a version row alone is ever pruned
  // (future cleanup), we don't want the workflow row to vanish. The reference
  // is declared inline (no AnyPgColumn type) — drizzle resolves the circular
  // workflows<->workflow_versions reference at table-build time.
  publishedVersionId: uuid("published_version_id").references(
    (): AnyPgColumn => workflowVersionsTable.id,
    { onDelete: "set null" },
  ),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const insertWorkflowSchema = createInsertSchema(workflowsTable).omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});

export type Workflow = typeof workflowsTable.$inferSelect;
export type InsertWorkflow = z.infer<typeof insertWorkflowSchema>;
