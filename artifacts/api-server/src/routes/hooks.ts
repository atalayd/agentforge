import { Router, type IRouter } from "express";
import { and, eq } from "drizzle-orm";
import {
  db,
  workflowsTable,
  workflowTriggersTable,
} from "@workspace/db";
import { startRun } from "../lib/runStarter";

const router: IRouter = Router();

/**
 * Public webhook ingest. The secret in the URL path IS the auth token —
 * keep it secret like an API key. We deliberately do NOT require Clerk auth
 * here because the whole point is to be callable by external systems
 * (Zapier, GitHub Actions, n8n, cURL, etc.).
 *
 * Body handling:
 *   - JSON object/array: stringified, becomes the run input.
 *   - JSON string: used directly.
 *   - Anything else: stringified.
 *
 * Returns 202 with { runId } so the caller can correlate; execution is async.
 */
router.post("/hooks/:secret", async (req, res): Promise<void> => {
  const secret = String(req.params.secret);
  if (!secret || secret.length < 16) {
    res.status(400).json({ error: "Invalid webhook secret" });
    return;
  }

  const [trigger] = await db
    .select()
    .from(workflowTriggersTable)
    .where(eq(workflowTriggersTable.secret, secret));

  if (!trigger) {
    // 404 (not 401) because the secret is the entire identifier; revealing
    // existence vs. wrong-secret would help attackers.
    res.status(404).json({ error: "Webhook not found" });
    return;
  }
  if (trigger.kind !== "webhook") {
    res.status(400).json({ error: "This trigger is not a webhook" });
    return;
  }
  if (!trigger.enabled) {
    res.status(403).json({ error: "Webhook is disabled" });
    return;
  }

  const [workflow] = await db
    .select()
    .from(workflowsTable)
    .where(
      and(
        eq(workflowsTable.id, trigger.workflowId),
        eq(workflowsTable.userId, trigger.userId),
      ),
    );
  if (!workflow) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }

  let input: string;
  if (req.body == null) {
    input = "";
  } else if (typeof req.body === "string") {
    input = req.body;
  } else {
    try {
      input = JSON.stringify(req.body);
    } catch {
      input = String(req.body);
    }
  }

  // Compute a bounded, redacted header subset up-front so both the accepted
  // and rejected branches snapshot the same evidence into the ring buffer.
  const safeHeaders: Record<string, string> = {};
  for (const [k, v] of Object.entries(req.headers)) {
    const key = k.toLowerCase();
    if (
      key === "content-type" ||
      key === "user-agent" ||
      key === "referer" ||
      key.startsWith("x-")
    ) {
      if (key.includes("auth") || key.includes("cookie")) continue;
      if (typeof v === "string") safeHeaders[key] = v.slice(0, 200);
      else if (Array.isArray(v)) safeHeaders[key] = v.join(", ").slice(0, 200);
    }
  }

  // Webhook always runs against the published snapshot — same reasoning as
  // cron. Returns 409 with a clear error if the workflow hasn't been published.
  const result = await startRun({
    workflow,
    userId: trigger.userId,
    input,
    triggeredBy: "webhook",
    triggerId: trigger.id,
    version: "published",
  });

  // Always snapshot a delivery record so the user can debug failures from the
  // UI without scraping server logs. We keep accepted + rejected entries in
  // the same bounded ring (10 most recent) so the inspector shows everything
  // the trigger has seen lately.
  const baseDelivery = {
    receivedAt: new Date().toISOString(),
    source: "webhook" as const,
    headers: safeHeaders,
    body: input.slice(0, 2048),
  };
  const newDelivery = result.ok
    ? {
        ...baseDelivery,
        runId: result.run.id,
        status: "accepted" as const,
        error: null,
      }
    : {
        ...baseDelivery,
        runId: null,
        status: "rejected" as const,
        error: result.error ?? `HTTP ${result.status}`,
      };
  const nextDeliveries = [newDelivery, ...(trigger.recentDeliveries ?? [])].slice(0, 10);

  await db
    .update(workflowTriggersTable)
    .set({
      ...(result.ok ? { lastFiredAt: new Date(), lastRunId: result.run.id } : {}),
      recentDeliveries: nextDeliveries,
    })
    .where(eq(workflowTriggersTable.id, trigger.id));

  if (!result.ok) {
    res
      .status(result.status)
      .json({ error: result.error, details: result.details });
    return;
  }

  res.status(202).json({ runId: result.run.id });
});

export default router;
