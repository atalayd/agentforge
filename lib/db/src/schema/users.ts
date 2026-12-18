import { pgTable, text, timestamp, jsonb } from "drizzle-orm/pg-core";

export const usersTable = pgTable("users", {
  id: text("id").primaryKey(),
  email: text("email"),
  name: text("name"),
  // Entitlement tier. "free" by default; "pro" once the user redeems an
  // invite code (or admin grants it). Effective tier may also come from
  // proExpiresAt — see /me for the resolution rule.
  tier: text("tier").notNull().default("free"),
  // Optional Pro expiration. When set in the future, the user is treated
  // as Pro until that timestamp regardless of `tier`. Used by admin-issued
  // promo codes that grant time-limited access.
  proExpiresAt: timestamp("pro_expires_at", { mode: "date" }),
  // RBAC: 'user' (default) or 'admin'. Admins gain access to /api/admin/*
  // routes and the in-app admin panel. Bootstrap admins are matched by
  // email via the ADMIN_EMAILS env var.
  role: text("role").notNull().default("user"),
  // Soft-ban: when set, requireAuth rejects the request with 403. Banned
  // users keep their data but cannot make API calls.
  bannedAt: timestamp("banned_at", { mode: "date" }),
  // Per-user feature flags (boolean toggles, e.g. {"workflowDiff":true}).
  // Read by feature-gated UI/API surfaces; managed from the admin panel.
  features: jsonb("features").$type<Record<string, boolean>>().notNull().default({}),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
});

export type User = typeof usersTable.$inferSelect;
export type InsertUser = typeof usersTable.$inferInsert;
