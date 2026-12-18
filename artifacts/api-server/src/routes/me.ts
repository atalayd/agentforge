import { Router, type IRouter } from "express";
import { and, eq, desc, count, gte, lte, sql } from "drizzle-orm";
import {
  db,
  agentsTable,
  workflowsTable,
  runsTable,
  auditLogTable,
  usersTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

router.get("/me", requireAuth, async (req, res): Promise<void> => {
  // Tier resolution:
  //   - "pro" if proExpiresAt is in the future (admin-granted time-limited)
  //   - else the stored `tier` column ("free" by default; "pro" once the
  //     user redeemed an invite code or admin granted it permanently).
  const [row] = await db
    .select({
      tier: usersTable.tier,
      proExpiresAt: usersTable.proExpiresAt,
      role: usersTable.role,
      features: usersTable.features,
    })
    .from(usersTable)
    .where(eq(usersTable.id, req.userId!));
  const expiresActive =
    row?.proExpiresAt && row.proExpiresAt.getTime() > Date.now();
  const tier = expiresActive ? "pro" : (row?.tier ?? "free");
  res.json({
    id: req.userId!,
    email: req.userEmail ?? null,
    name: req.userName ?? null,
    tier,
    proExpiresAt: row?.proExpiresAt ? row.proExpiresAt.toISOString() : null,
    isAdmin: (row?.role ?? "user") === "admin",
    features: row?.features ?? {},
  });
});

router.get("/me/stats", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const [{ value: agentCount }] = await db
    .select({ value: count() })
    .from(agentsTable)
    .where(eq(agentsTable.userId, userId));
  const [{ value: workflowCount }] = await db
    .select({ value: count() })
    .from(workflowsTable)
    .where(eq(workflowsTable.userId, userId));
  const [{ value: runCount }] = await db
    .select({ value: count() })
    .from(runsTable)
    .where(eq(runsTable.userId, userId));
  const recent = await db
    .select()
    .from(runsTable)
    .where(eq(runsTable.userId, userId))
    .orderBy(desc(runsTable.createdAt))
    .limit(10);
  res.json({
    agentCount,
    workflowCount,
    runCount,
    recentRuns: recent,
  });
});

router.get("/me/audit", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 50;

  // All filters are AND-combined and optional. The (userId, createdAt) index
  // keeps this fast even with date-range scans.
  const conds = [eq(auditLogTable.userId, userId)];
  if (typeof req.query.action === "string" && req.query.action) {
    conds.push(eq(auditLogTable.action, req.query.action));
  }
  if (typeof req.query.resourceType === "string" && req.query.resourceType) {
    conds.push(eq(auditLogTable.resourceType, req.query.resourceType));
  }
  if (typeof req.query.since === "string") {
    const d = new Date(req.query.since);
    if (!isNaN(d.getTime())) conds.push(gte(auditLogTable.createdAt, d));
  }
  if (typeof req.query.until === "string") {
    const d = new Date(req.query.until);
    if (!isNaN(d.getTime())) conds.push(lte(auditLogTable.createdAt, d));
  }

  const rows = await db
    .select()
    .from(auditLogTable)
    .where(and(...conds))
    .orderBy(desc(auditLogTable.createdAt))
    .limit(limit);
  res.json(rows);
});

/**
 * Time-series for the dashboard sparklines. Returns one bucket per UTC day
 * for the trailing N days (default 14, capped at 90). We compute the buckets
 * in JS rather than SQL date_trunc so the response includes empty days
 * (zeros) rather than gaps — sparklines need a contiguous series to render.
 */
router.get("/me/trends", requireAuth, async (req, res): Promise<void> => {
  const userId = req.userId!;
  const rawDays = Number(req.query.days);
  const days = Number.isFinite(rawDays) && rawDays > 0 ? Math.min(Math.floor(rawDays), 90) : 14;

  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (days - 1));

  // Pull aggregates grouped by UTC day. costUsd is numeric — coerce to float.
  const rows = await db
    .select({
      day: sql<string>`to_char(date_trunc('day', ${runsTable.createdAt}), 'YYYY-MM-DD')`,
      total: count(),
      succeeded: sql<number>`sum(case when ${runsTable.status} = 'succeeded' then 1 else 0 end)::int`,
      failed: sql<number>`sum(case when ${runsTable.status} = 'failed' then 1 else 0 end)::int`,
      cost: sql<string>`coalesce(sum(${runsTable.costUsd}), 0)::text`,
    })
    .from(runsTable)
    .where(and(eq(runsTable.userId, userId), gte(runsTable.createdAt, since)))
    .groupBy(sql`date_trunc('day', ${runsTable.createdAt})`);

  const byDay = new Map(rows.map((r) => [r.day, r]));
  const series = [] as Array<{
    day: string;
    runs: number;
    succeeded: number;
    failed: number;
    cost: number;
    successRate: number;
  }>;
  for (let i = 0; i < days; i += 1) {
    const d = new Date(since);
    d.setUTCDate(since.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    const r = byDay.get(key);
    const total = r ? Number(r.total) : 0;
    const succeeded = r ? Number(r.succeeded) : 0;
    const failed = r ? Number(r.failed) : 0;
    series.push({
      day: key,
      runs: total,
      succeeded,
      failed,
      cost: r ? Number(r.cost) : 0,
      // Avoid divide-by-zero; empty days report 0% rather than NaN.
      successRate: total > 0 ? Math.round((succeeded / total) * 100) : 0,
    });
  }
  res.json({ days, series });
});

export default router;
