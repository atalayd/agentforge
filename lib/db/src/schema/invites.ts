import { pgTable, text, integer, timestamp } from "drizzle-orm/pg-core";

export const inviteCodesTable = pgTable("invite_codes", {
  code: text("code").primaryKey(),
  createdByUserId: text("created_by_user_id").notNull(),
  note: text("note"),
  maxUses: integer("max_uses").notNull().default(1),
  useCount: integer("use_count").notNull().default(0),
  expiresAt: timestamp("expires_at", { mode: "date" }),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});

export type InviteCode = typeof inviteCodesTable.$inferSelect;
export type InsertInviteCode = typeof inviteCodesTable.$inferInsert;
