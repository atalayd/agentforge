import { pgTable, text, timestamp, uuid, jsonb, integer, uniqueIndex } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { workflowsTable, type WorkflowGraph } from "./workflows";

/**
 * Immutable snapshot of a workflow taken at "publish" time. The draft graph on
 * `workflowsTable` is what the studio edits live; published runs (cron, webhook,
 * any caller that opts in) execute against the latest version row instead, so
 * editing while a scheduled run is in flight is safe.
 *
 * `version` is monotonic per workflow, starting at 1. We could derive it from
 * COUNT(*) but storing it explicitly makes the publish endpoint a simple
 * MAX+1 and lets us reference versions by short integer in the UI.
 */
export const workflowVersionsTable = pgTable(
  "workflow_versions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workflowId: uuid("workflow_id")
      .notNull()
      .references(() => workflowsTable.id, { onDelete: "cascade" }),
    version: integer("version").notNull(),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    graph: jsonb("graph").$type<WorkflowGraph>().notNull(),
    publishedBy: text("published_by")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    publishedAt: timestamp("published_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => ({
    byWorkflowVersion: uniqueIndex("workflow_versions_wf_version_idx").on(
      t.workflowId,
      t.version,
    ),
  }),
);

export type WorkflowVersion = typeof workflowVersionsTable.$inferSelect;
export type InsertWorkflowVersion = typeof workflowVersionsTable.$inferInsert;
