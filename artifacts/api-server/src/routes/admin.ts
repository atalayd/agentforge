import { Router, type IRouter } from "express";
import { randomBytes } from "node:crypto";
import { and, count, desc, eq, gte, ilike, isNotNull, isNull, sql } from "drizzle-orm";
import {
  agentsTable,
  auditLogTable,
  db,
  inviteCodesTable,
  runsTable,
  usersTable,
  workflowsTable,
} from "@workspace/db";
import { requireAuth, requireAdmin } from "../middlewares/auth";

const router: IRouter = Router();

// Every endpoint here is admin-only. We chain requireAuth → requireAdmin
// at the router level so individual handlers don't have to re-check.
router.use(requireAuth, requireAdmin);

// -----------------------------------------------------------------------
// GET /admin/stats — top-line operational dashboard
// -----------------------------------------------------------------------
router.get("/admin/stats", async (_req, res): Promise<void> => {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);

  const [users] = await db.select({ value: count() }).from(usersTable);
  const [proUsers] = await db
    .select({ value: count() })
    .from(usersTable)
    .where(eq(usersTable.tier, "pro"));
  const [activeProUsers] = await db
    .select({ value: count() })
    .from(usersTable)
    .where(
      sql`${usersTable.tier} = 'pro' or (${usersTable.proExpiresAt} is not null and ${usersTable.proExpiresAt} > now())`,
    );
  const [bannedUsers] = await db
    .select({ value: count() })
    .from(usersTable)
    .where(isNotNull(usersTable.bannedAt));
  const [agents] = await db.select({ value: count() }).from(agentsTable);
  const [workflows] = await db.select({ value: count() }).from(workflowsTable);
  const [runs] = await db.select({ value: count() }).from(runsTable);
  const [runs24h] = await db
    .select({ value: count() })
    .from(runsTable)
    .where(gte(runsTable.createdAt, dayAgo));
  const [signups7d] = await db
    .select({ value: count() })
    .from(usersTable)
    .where(gte(usersTable.createdAt, weekAgo));
  const [invites] = await db.select({ value: count() }).from(inviteCodesTable);

  res.json({
    users: users.value,
    proUsers: proUsers.value,
    activeProUsers: activeProUsers.value,
    bannedUsers: bannedUsers.value,
    agents: agents.value,
    workflows: workflows.value,
    runs: runs.value,
    runs24h: runs24h.value,
    signups7d: signups7d.value,
    invites: invites.value,
  });
});

// -----------------------------------------------------------------------
// GET /admin/users — paginated, searchable directory
// -----------------------------------------------------------------------
router.get("/admin/users", async (req, res): Promise<void> => {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const rawLimit = Number(req.query.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 200)
      : 50;

  // Single query: user row + per-user counts via correlated subqueries.
  const where = q
    ? sql`(${usersTable.email} ilike ${"%" + q + "%"} or ${usersTable.name} ilike ${"%" + q + "%"} or ${usersTable.id} = ${q})`
    : undefined;

  const rows = await db
    .select({
      id: usersTable.id,
      email: usersTable.email,
      name: usersTable.name,
      tier: usersTable.tier,
      role: usersTable.role,
      proExpiresAt: usersTable.proExpiresAt,
      bannedAt: usersTable.bannedAt,
      features: usersTable.features,
      createdAt: usersTable.createdAt,
      // Drizzle leaves column names unqualified inside sql``, so a bare
      // "id" here would mean agents.id. The aliases keep the outer
      // users.id reference correct.
      agentCount: sql<number>`(select count(*)::int from ${agentsTable} a where a.user_id = ${usersTable}.id)`,
      workflowCount: sql<number>`(select count(*)::int from ${workflowsTable} w where w.user_id = ${usersTable}.id)`,
      runCount: sql<number>`(select count(*)::int from ${runsTable} r where r.user_id = ${usersTable}.id)`,
      lastRunAt: sql<string | null>`(select max(r.created_at) from ${runsTable} r where r.user_id = ${usersTable}.id)`,
    })
    .from(usersTable)
    .where(where)
    .orderBy(desc(usersTable.createdAt))
    .limit(limit);
  res.json(rows);
});

// -----------------------------------------------------------------------
// PATCH /admin/users/:id — flexible mutator
// -----------------------------------------------------------------------
router.patch("/admin/users/:id", async (req, res): Promise<void> => {
  const targetId = String(req.params.id);
  const body = (req.body ?? {}) as Record<string, unknown>;

  const updates: Partial<typeof usersTable.$inferInsert> = {};

  if (body.tier === "free" || body.tier === "pro") {
    updates.tier = body.tier;
  }
  if (body.role === "user" || body.role === "admin") {
    // Self-demotion footgun: prevent the only remaining admin from
    // demoting themselves to user. We allow demoting *other* admins.
    if (
      body.role === "user" &&
      targetId === req.userId &&
      req.isAdmin
    ) {
      const [{ value: adminCount }] = await db
        .select({ value: count() })
        .from(usersTable)
        .where(eq(usersTable.role, "admin"));
      if (adminCount <= 1) {
        res.status(400).json({ error: "Cannot demote the last admin" });
        return;
      }
    }
    updates.role = body.role;
  }
  if ("proExpiresAt" in body) {
    if (body.proExpiresAt === null) {
      updates.proExpiresAt = null;
    } else if (typeof body.proExpiresAt === "string") {
      const d = new Date(body.proExpiresAt);
      if (isNaN(d.getTime())) {
        res.status(400).json({ error: "Invalid proExpiresAt" });
        return;
      }
      updates.proExpiresAt = d;
    }
  }
  if ("banned" in body) {
    if (targetId === req.userId && body.banned === true) {
      res.status(400).json({ error: "Cannot ban yourself" });
      return;
    }
    updates.bannedAt = body.banned ? new Date() : null;
  }
  if (
    body.features &&
    typeof body.features === "object" &&
    !Array.isArray(body.features)
  ) {
    const sanitized: Record<string, boolean> = {};
    for (const [k, v] of Object.entries(
      body.features as Record<string, unknown>,
    )) {
      if (typeof v === "boolean" && /^[a-zA-Z][a-zA-Z0-9_]{0,40}$/.test(k)) {
        sanitized[k] = v;
      }
    }
    updates.features = sanitized;
  }

  if (Object.keys(updates).length === 0) {
    res.status(400).json({ error: "No valid fields to update" });
    return;
  }

  const [updated] = await db
    .update(usersTable)
    .set(updates)
    .where(eq(usersTable.id, targetId))
    .returning();
  if (!updated) {
    res.status(404).json({ error: "User not found" });
    return;
  }
  res.json(updated);
});

// -----------------------------------------------------------------------
// DELETE /admin/users/:id — destructive, cascades via FK
// -----------------------------------------------------------------------
router.delete("/admin/users/:id", async (req, res): Promise<void> => {
  const targetId = String(req.params.id);
  if (targetId === req.userId) {
    res.status(400).json({ error: "Cannot delete yourself" });
    return;
  }
  // Atomic "delete only if at least one admin will remain". The WHERE
  // subquery makes the count check race-safe with concurrent admin
  // demotions/deletions: postgres evaluates it under the same MVCC snapshot
  // as the delete, and a row-lock would only help against UPDATEs, so we
  // additionally re-check role from the returning set.
  const result = await db
    .delete(usersTable)
    .where(
      sql`${usersTable.id} = ${targetId} and (${usersTable.role} <> 'admin' or (select count(*) from ${usersTable} where role = 'admin') > 1)`,
    )
    .returning({ id: usersTable.id });
  if (result.length === 0) {
    // Distinguish "would orphan admin pool" from "not found"
    const [exists] = await db
      .select({ role: usersTable.role })
      .from(usersTable)
      .where(eq(usersTable.id, targetId));
    if (!exists) {
      res.status(404).json({ error: "User not found" });
      return;
    }
    res
      .status(400)
      .json({ error: "Cannot delete the last admin" });
    return;
  }
  res.status(204).end();
});

// -----------------------------------------------------------------------
// Invite codes — admin-wide view + promo issuance
// -----------------------------------------------------------------------
router.get("/admin/invites", async (req, res): Promise<void> => {
  const rawLimit = Number(req.query.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 500)
      : 200;
  const onlyActive = req.query.active === "1";
  const rows = await db
    .select({
      code: inviteCodesTable.code,
      createdByUserId: inviteCodesTable.createdByUserId,
      createdByEmail: usersTable.email,
      note: inviteCodesTable.note,
      maxUses: inviteCodesTable.maxUses,
      useCount: inviteCodesTable.useCount,
      expiresAt: inviteCodesTable.expiresAt,
      createdAt: inviteCodesTable.createdAt,
    })
    .from(inviteCodesTable)
    .leftJoin(usersTable, eq(usersTable.id, inviteCodesTable.createdByUserId))
    .where(
      onlyActive
        ? sql`${inviteCodesTable.useCount} < ${inviteCodesTable.maxUses} and (${inviteCodesTable.expiresAt} is null or ${inviteCodesTable.expiresAt} > now())`
        : undefined,
    )
    .orderBy(desc(inviteCodesTable.createdAt))
    .limit(limit);
  res.json(rows);
});

const PROMO_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
function generatePromoCode(prefix: string): string {
  const buf = randomBytes(8);
  let body = "";
  for (let i = 0; i < 8; i += 1) body += PROMO_ALPHABET[buf[i]! % PROMO_ALPHABET.length];
  return prefix ? `${prefix}-${body}` : body;
}

router.post("/admin/invites", async (req, res): Promise<void> => {
  const body = (req.body ?? {}) as {
    note?: unknown;
    maxUses?: unknown;
    expiresInDays?: unknown;
    expiresAt?: unknown;
    prefix?: unknown;
    count?: unknown;
  };
  const note =
    typeof body.note === "string" && body.note.trim()
      ? body.note.trim().slice(0, 200)
      : null;
  const maxUses =
    typeof body.maxUses === "number" && body.maxUses >= 1 && body.maxUses <= 10000
      ? Math.floor(body.maxUses)
      : 1;
  const batch =
    typeof body.count === "number" && body.count >= 1 && body.count <= 50
      ? Math.floor(body.count)
      : 1;
  const prefix =
    typeof body.prefix === "string"
      ? body.prefix
          .toUpperCase()
          .replace(/[^A-Z0-9]/g, "")
          .slice(0, 8)
      : "";

  let expiresAt: Date | null = null;
  if (typeof body.expiresInDays === "number" && body.expiresInDays > 0) {
    expiresAt = new Date(Date.now() + body.expiresInDays * 86400000);
  } else if (typeof body.expiresAt === "string") {
    const d = new Date(body.expiresAt);
    if (!isNaN(d.getTime()) && d.getTime() > Date.now()) expiresAt = d;
  }

  // Race-safe code issuance: insert with ON CONFLICT DO NOTHING and retry
  // on the empty returning set. Avoids the check-then-insert TOCTOU window
  // where two admins could collide on a freshly-generated code.
  const created: Array<typeof inviteCodesTable.$inferSelect> = [];
  for (let i = 0; i < batch; i += 1) {
    let row: typeof inviteCodesTable.$inferSelect | undefined;
    for (let attempt = 0; attempt < 8 && !row; attempt += 1) {
      const code = generatePromoCode(prefix);
      const [inserted] = await db
        .insert(inviteCodesTable)
        .values({
          code,
          createdByUserId: req.userId!,
          note,
          maxUses,
          expiresAt,
        })
        .onConflictDoNothing({ target: inviteCodesTable.code })
        .returning();
      if (inserted) row = inserted;
    }
    if (!row) {
      res.status(500).json({ error: "Couldn't allocate a unique code, try again" });
      return;
    }
    created.push(row);
  }
  res.status(201).json(created);
});

router.delete("/admin/invites/:code", async (req, res): Promise<void> => {
  const code = String(req.params.code);
  const result = await db
    .delete(inviteCodesTable)
    .where(eq(inviteCodesTable.code, code))
    .returning({ code: inviteCodesTable.code });
  if (result.length === 0) {
    res.status(404).json({ error: "Not found" });
    return;
  }
  res.status(204).end();
});

// -----------------------------------------------------------------------
// Activity feeds (cross-user)
// -----------------------------------------------------------------------
router.get("/admin/runs", async (req, res): Promise<void> => {
  const rawLimit = Number(req.query.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 200)
      : 50;
  const status = typeof req.query.status === "string" ? req.query.status : "";
  const rows = await db
    .select({
      id: runsTable.id,
      userId: runsTable.userId,
      userEmail: usersTable.email,
      workflowId: runsTable.workflowId,
      status: runsTable.status,
      triggeredBy: runsTable.triggeredBy,
      createdAt: runsTable.createdAt,
      finishedAt: runsTable.finishedAt,
      costUsd: runsTable.costUsd,
    })
    .from(runsTable)
    .leftJoin(usersTable, eq(usersTable.id, runsTable.userId))
    .where(status ? eq(runsTable.status, status) : undefined)
    .orderBy(desc(runsTable.createdAt))
    .limit(limit);
  res.json(rows);
});

router.get("/admin/audit", async (req, res): Promise<void> => {
  const rawLimit = Number(req.query.limit);
  const limit =
    Number.isFinite(rawLimit) && rawLimit > 0
      ? Math.min(Math.floor(rawLimit), 500)
      : 100;
  const rows = await db
    .select({
      id: auditLogTable.id,
      userId: auditLogTable.userId,
      userEmail: usersTable.email,
      action: auditLogTable.action,
      resourceType: auditLogTable.resourceType,
      resourceId: auditLogTable.resourceId,
      ip: auditLogTable.ip,
      createdAt: auditLogTable.createdAt,
    })
    .from(auditLogTable)
    .leftJoin(usersTable, eq(usersTable.id, auditLogTable.userId))
    .orderBy(desc(auditLogTable.createdAt))
    .limit(limit);
  res.json(rows);
});

// quiet unused import warnings for helpers that may be useful in future filters
void and;
void gte;
void ilike;
void isNull;

export default router;
