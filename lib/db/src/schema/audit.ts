import { pgTable, text, timestamp, jsonb, serial, index } from "drizzle-orm/pg-core";
import { usersTable } from "./users";

/**
 * Append-only audit log. One row per *successful* mutating HTTP request.
 *
 * - `action`        dot-namespaced verb, e.g. `workflow.create`, `agent.delete`,
 *                   `credential.create`, `run.start`, `template.instantiate`.
 * - `resourceType`  bare resource noun (`workflow`, `agent`, …) — useful for
 *                   filtering when the same UI surface mutates several types.
 * - `resourceId`    primary key of the touched row, when known.
 * - `before` / `after`  redacted JSON snapshots; secrets MUST be stripped at
 *                   the route layer before pushing the audit draft.
 *
 * Indexed on (userId, createdAt desc) because every read is "show the most
 * recent N actions for this user." Resource-scoped lookups are rare today;
 * we'll add a (resourceType, resourceId) index when versioning ships.
 */
export const auditLogTable = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => usersTable.id, { onDelete: "cascade" }),
    action: text("action").notNull(),
    resourceType: text("resource_type").notNull(),
    resourceId: text("resource_id"),
    before: jsonb("before").$type<unknown>(),
    after: jsonb("after").$type<unknown>(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  },
  (t) => ({
    byUserCreated: index("audit_log_user_created_idx").on(t.userId, t.createdAt),
  }),
);

export type AuditLogRow = typeof auditLogTable.$inferSelect;
export type InsertAuditLog = typeof auditLogTable.$inferInsert;
