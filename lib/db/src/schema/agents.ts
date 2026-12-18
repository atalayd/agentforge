import { pgTable, text, timestamp, uuid, jsonb, real } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";
import { usersTable } from "./users";

export const agentsTable = pgTable("agents", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: text("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").notNull().default(""),
  role: text("role").notNull().default("worker"),
  systemPrompt: text("system_prompt").notNull().default(""),
  model: text("model").notNull().default("gpt-5-mini"),
  temperature: real("temperature").notNull().default(1),
  tools: jsonb("tools").$type<string[]>().notNull().default([]),
  knowledge: text("knowledge").notNull().default(""),
  createdAt: timestamp("created_at", { mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { mode: "date" }).notNull().defaultNow(),
});

export const insertAgentSchema = createInsertSchema(agentsTable).omit({
  id: true,
  userId: true,
  createdAt: true,
  updatedAt: true,
});

export type Agent = typeof agentsTable.$inferSelect;
export type InsertAgent = z.infer<typeof insertAgentSchema>;
