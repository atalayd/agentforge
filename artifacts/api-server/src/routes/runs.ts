import { Router, type IRouter } from "express";
import { and, eq, desc, gte, lte, inArray } from "drizzle-orm";
import {
  db,
  runsTable,
  workflowsTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { loadRunEvents } from "../lib/executor";
import { runStreamHub } from "../lib/runStream";
import { startRun } from "../lib/runStarter";

const router: IRouter = Router();

// Statuses are validated against this allowlist before being injected into a
// SQL `IN (…)` to avoid surprising downstream code with unknown values.
const RUN_STATUSES = new Set(["running", "succeeded", "failed", "cancelled"]);
const TRIGGER_SOURCES = new Set(["manual", "webhook", "cron"]);

/**
 * Collect the standard filter set used by both /workflows/:id/runs and the
 * top-level /runs list. All filters are AND-combined; missing filters are
 * silently ignored. The caller already provides the per-user authz clause.
 */
function buildRunFilters(query: Record<string, unknown>) {
  const conds = [] as Array<ReturnType<typeof eq>>;
  const status = typeof query.status === "string" ? query.status.split(",").filter((s) => RUN_STATUSES.has(s)) : [];
  if (status.length === 1) conds.push(eq(runsTable.status, status[0]));
  else if (status.length > 1) conds.push(inArray(runsTable.status, status));

  const triggeredBy =
    typeof query.triggeredBy === "string" && TRIGGER_SOURCES.has(query.triggeredBy)
      ? query.triggeredBy
      : null;
  if (triggeredBy) conds.push(eq(runsTable.triggeredBy, triggeredBy));

  if (typeof query.workflowId === "string" && /^[0-9a-f-]{36}$/i.test(query.workflowId)) {
    conds.push(eq(runsTable.workflowId, query.workflowId));
  }
  if (typeof query.since === "string") {
    const d = new Date(query.since);
    if (!isNaN(d.getTime())) conds.push(gte(runsTable.createdAt, d));
  }
  if (typeof query.until === "string") {
    const d = new Date(query.until);
    if (!isNaN(d.getTime())) conds.push(lte(runsTable.createdAt, d));
  }
  return conds;
}

router.get("/workflows/:id/runs", requireAuth, async (req, res): Promise<void> => {
  const workflowId = String(req.params.id);
  const conds = [
    eq(runsTable.workflowId, workflowId),
    eq(runsTable.userId, req.userId!),
    ...buildRunFilters(req.query as Record<string, unknown>),
  ];
  const rows = await db
    .select()
    .from(runsTable)
    .where(and(...conds))
    .orderBy(desc(runsTable.createdAt))
    .limit(100);
  res.json(rows);
});

/**
 * Top-level run list, used by the global /runs UI. Honours the same filter
 * params as the workflow-scoped variant (status, triggeredBy, workflowId,
 * since, until). Cap is 200 to keep the table render snappy.
 */
router.get("/runs", requireAuth, async (req, res): Promise<void> => {
  const conds = [
    eq(runsTable.userId, req.userId!),
    ...buildRunFilters(req.query as Record<string, unknown>),
  ];
  const rawLimit = Number(req.query.limit);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 200) : 100;
  const rows = await db
    .select()
    .from(runsTable)
    .where(and(...conds))
    .orderBy(desc(runsTable.createdAt))
    .limit(limit);
  res.json(rows);
});

/**
 * CSV export of the (filtered) run list. We deliberately keep this as a
 * synchronous response (no streaming) because the row cap is 1000 — well
 * within memory bounds and avoids the corner cases of partial-failure mid-
 * stream. If users start hitting the cap, switch to a server-sent stream.
 */
router.get("/runs/export.csv", requireAuth, async (req, res): Promise<void> => {
  const conds = [
    eq(runsTable.userId, req.userId!),
    ...buildRunFilters(req.query as Record<string, unknown>),
  ];
  const rows = await db
    .select()
    .from(runsTable)
    .where(and(...conds))
    .orderBy(desc(runsTable.createdAt))
    .limit(1000);

  const header = [
    "id",
    "workflowId",
    "status",
    "triggeredBy",
    "createdAt",
    "finishedAt",
    "durationMs",
    "inputTokens",
    "outputTokens",
    "costUsd",
    "input",
    "output",
    "error",
  ];
  const csvCell = (v: unknown): string => {
    if (v == null) return "";
    const s = String(v).replace(/\r?\n/g, " ");
    if (/[",]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
    return s;
  };

  const lines = [header.join(",")];
  for (const r of rows) {
    const duration =
      r.finishedAt && r.createdAt ? r.finishedAt.getTime() - r.createdAt.getTime() : null;
    lines.push(
      [
        r.id,
        r.workflowId,
        r.status,
        r.triggeredBy,
        r.createdAt.toISOString(),
        r.finishedAt?.toISOString() ?? "",
        duration ?? "",
        r.inputTokens ?? "",
        r.outputTokens ?? "",
        r.costUsd ?? "",
        r.input,
        r.output ?? "",
        r.error ?? "",
      ]
        .map(csvCell)
        .join(","),
    );
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="agentforge-runs-${new Date().toISOString().slice(0, 10)}.csv"`,
  );
  res.send(lines.join("\n"));
});

router.post("/workflows/:id/runs", requireAuth, async (req, res): Promise<void> => {
  const workflowId = String(req.params.id);
  const input = typeof req.body?.input === "string" ? req.body.input : "";
  const version = req.body?.version === "published" ? "published" : "draft";

  const [workflow] = await db
    .select()
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, workflowId), eq(workflowsTable.userId, req.userId!)));
  if (!workflow) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }

  const result = await startRun({
    workflow,
    userId: req.userId!,
    input,
    triggeredBy: "manual",
    version,
  });
  if (!result.ok) {
    res.status(result.status).json({ error: result.error, details: result.details });
    return;
  }
  req.audit?.({
    action: "run.start",
    resourceType: "run",
    resourceId: result.run.id,
    after: { workflowId, triggeredBy: "manual", inputLength: input.length, version },
  });
  res.status(201).json(result.run);
});

router.get("/runs/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [run] = await db
    .select()
    .from(runsTable)
    .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  const events = await loadRunEvents(id);
  res.json({ ...run, events });
});

/**
 * Cooperative cancel. Marks the row as cancelled and emits a stream-end so
 * the UI stops listening. The executor continues to completion in the
 * background (we have no in-process abort signal), but its final terminal
 * write won't override our `cancelled` status — see executor.ts where the
 * status update uses a WHERE status='running' guard. This keeps the feature
 * self-contained without invasive executor surgery.
 *
 * Returns 409 if the run already terminated.
 */
router.post("/runs/:id/cancel", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [run] = await db
    .select()
    .from(runsTable)
    .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }
  if (run.status !== "running") {
    res.status(409).json({ error: `Run is already ${run.status}` });
    return;
  }
  // Status guard: only flip if still running so we don't race a successful
  // finish that landed between the SELECT and UPDATE.
  const updated = await db
    .update(runsTable)
    .set({ status: "cancelled", finishedAt: new Date(), error: "Cancelled by user" })
    .where(and(eq(runsTable.id, id), eq(runsTable.status, "running")))
    .returning();
  if (updated.length === 0) {
    res.status(409).json({ error: "Run finished before cancel could take effect" });
    return;
  }
  // Tell any open stream subscribers to disconnect cleanly. They'll see the
  // cancelled status on reconnect via /runs/:id.
  runStreamHub.publish(id, { type: "stream.end", status: "cancelled", seq: Number.MAX_SAFE_INTEGER });
  runStreamHub.finish(id);
  req.audit?.({
    action: "run.cancel",
    resourceType: "run",
    resourceId: id,
    after: { workflowId: run.workflowId },
  });
  res.json(updated[0]);
});

router.get("/runs/:id/stream", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [run] = await db
    .select()
    .from(runsTable)
    .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  let lastSentSeq = 0;
  const sendEvent = (ev: { seq: number } & Record<string, unknown>) => {
    if (typeof ev.seq === "number" && ev.seq <= lastSentSeq) return;
    if (typeof ev.seq === "number") lastSentSeq = ev.seq;
    res.write(`data: ${JSON.stringify(ev)}\n\n`);
  };

  const liveBuffer: Array<{ seq: number } & Record<string, unknown>> = [];
  let replayDone = false;

  const cleanup = runStreamHub.subscribe(
    id,
    (event) => {
      const ev = event as { seq: number } & Record<string, unknown>;
      if (!replayDone) {
        liveBuffer.push(ev);
      } else {
        sendEvent(ev);
      }
    },
    () => {
      res.write(`data: ${JSON.stringify({ type: "stream.end" })}\n\n`);
      clearInterval(heartbeat);
      res.end();
    },
  );

  try {
    const past = await loadRunEvents(id);
    for (const ev of past) {
      sendEvent(ev as { seq: number } & Record<string, unknown>);
    }
  } catch (err) {
    req.log.error({ err, runId: id }, "Failed to replay run events");
  }
  replayDone = true;
  for (const ev of liveBuffer) sendEvent(ev);
  liveBuffer.length = 0;

  const stillRunning = run.status === "running" && !runStreamHub.isFinished(id);
  if (!stillRunning) {
    res.write(`data: ${JSON.stringify({ type: "stream.end", status: run.status })}\n\n`);
    cleanup();
    res.end();
    return;
  }

  const heartbeat = setInterval(() => {
    res.write(`: heartbeat\n\n`);
  }, 15_000);

  req.on("close", () => {
    clearInterval(heartbeat);
    cleanup();
  });
});

export default router;
