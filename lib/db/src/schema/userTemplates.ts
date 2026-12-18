import { pgTable, text, timestamp, uuid, jsonb, integer } from "drizzle-orm/pg-core";
import { usersTable } from "./users";
import { workflowsTable, type WorkflowGraph } from "./workflows";

/**
 * User-saved workflow templates. Distinct from the built-in TEMPLATES catalog
 * (which lives in code as a static array) — these are workflows the user
 * snapshotted from their own account so they can spin up similar ones later.
 *
 * Scope: personal-only. No public/marketplace flag yet — that's a separate
 * sprint and would need moderation, abuse handling, etc.
 *
 * We snapshot the entire graph + agent definitions inline so deleting the
 * source workflow or its agents doesn't break the template. The template is
 * a frozen artifact.
 */
export const userTemplatesTable = pgTable("user_templates", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id")
    .notNull()
    .references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  // Snapshotted graph at save time. agentId references inside data.agentId
  // are rewritten to "agentKey:<index>" so instantiation knows which inline
  // agent definition to clone — same pattern as the built-in templates.
  graph: jsonb("graph").$type<WorkflowGraph>().notNull(),
  // Inline agent specs; instantiation creates fresh agent rows from these.
  agents: jsonb("agents").$type<UserTemplateAgent[]>().notNull().default([]),
  sourceWorkflowId: uuid("source_workflow_id"),
  nodeCount: integer("node_count").notNull().default(0),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});

export type UserTemplateAgent = {
  key: string;
  spec: {
    name: string;
    description?: string;
    role?: string;
    systemPrompt?: string;
    model?: string;
    temperature?: number;
    tools?: string[];
    knowledge?: string;
  };
};

export type UserTemplate = typeof userTemplatesTable.$inferSelect;
export type InsertUserTemplate = typeof userTemplatesTable.$inferInsert;

export { workflowsTable };
