import { Router, type IRouter } from "express";
import { and, eq, isNull } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  db,
  runsTable,
  workflowsTable,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { startRun } from "../lib/runStarter";
import { loadRunEvents } from "../lib/executor";

const router: IRouter = Router();

function generateShareToken(): string {
  return randomBytes(18).toString("base64url");
}

/**
 * Fork: re-run a workflow with the same input as a past run. The new run is
 * tagged with `forkedFromRunId` so the lineage is queryable. We deliberately
 * re-validate the graph (workflow may have been edited since the original
 * run); same auth + ownership checks as a manual run.
 */
router.post("/runs/:id/fork", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const overrideInput =
    typeof req.body?.input === "string" ? req.body.input : null;

  const [parent] = await db
    .select()
    .from(runsTable)
    .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
  if (!parent) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  const [workflow] = await db
    .select()
    .from(workflowsTable)
    .where(
      and(
        eq(workflowsTable.id, parent.workflowId),
        eq(workflowsTable.userId, req.userId!),
      ),
    );
  if (!workflow) {
    res.status(404).json({ error: "Workflow no longer exists" });
    return;
  }

  const result = await startRun({
    workflow,
    userId: req.userId!,
    input: overrideInput ?? parent.input,
    triggeredBy: "manual",
    forkedFromRunId: parent.id,
  });
  if (!result.ok) {
    res
      .status(result.status)
      .json({ error: result.error, details: result.details });
    return;
  }

  req.audit?.({
    action: "run.start",
    resourceType: "run",
    resourceId: result.run.id,
    after: {
      workflowId: workflow.id,
      triggeredBy: "manual",
      forkedFromRunId: parent.id,
      inputLength: (overrideInput ?? parent.input).length,
    },
  });
  res.status(201).json(result.run);
});

/**
 * Share: mint a public read-only token for the run. Idempotent — returns
 * the existing token if one already exists. The token IS the auth credential
 * for /api/public/runs/:token, same as webhook secrets.
 */
router.post("/runs/:id/share", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [run] = await db
    .select()
    .from(runsTable)
    .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
  if (!run) {
    res.status(404).json({ error: "Run not found" });
    return;
  }

  if (run.shareToken) {
    res.json({ shareToken: run.shareToken });
    return;
  }

  // Atomic mint: conditional UPDATE only sets a token when none exists.
  // If a concurrent request already minted one, the WHERE ... IS NULL clause
  // matches zero rows and we fall through to re-read the canonical value.
  // This makes POST /share truly idempotent under racing tabs/retries.
  const token = generateShareToken();
  await db
    .update(runsTable)
    .set({ shareToken: token })
    .where(and(eq(runsTable.id, id), isNull(runsTable.shareToken)));

  const [canonical] = await db
    .select({ shareToken: runsTable.shareToken })
    .from(runsTable)
    .where(eq(runsTable.id, id));

  res.json({ shareToken: canonical?.shareToken ?? token });
});

router.delete(
  "/runs/:id/share",
  requireAuth,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const [run] = await db
      .select()
      .from(runsTable)
      .where(and(eq(runsTable.id, id), eq(runsTable.userId, req.userId!)));
    if (!run) {
      res.status(404).json({ error: "Run not found" });
      return;
    }
    await db
      .update(runsTable)
      .set({ shareToken: null })
      .where(eq(runsTable.id, id));
    res.status(204).end();
  },
);

/**
 * Public read-only run viewer. NO auth — the share token is the credential.
 * Returns sanitised run + workflow.graph + events so the public viewer page
 * can replay the exact same canvas the owner saw, without exposing the
 * workflow id, user id, or any other private metadata.
 */
router.get("/public/runs/:token", async (req, res): Promise<void> => {
  const token = String(req.params.token);
  if (!token || token.length < 16) {
    res.status(400).json({ error: "Invalid share token" });
    return;
  }
  const [run] = await db
    .select()
    .from(runsTable)
    .where(eq(runsTable.shareToken, token));
  if (!run) {
    // 404 (not 401) — leaks no info about whether the token "ever existed".
    res.status(404).json({ error: "Shared run not found" });
    return;
  }

  const [workflow] = await db
    .select()
    .from(workflowsTable)
    .where(eq(workflowsTable.id, run.workflowId));

  const events = await loadRunEvents(run.id);

  res.json({
    run: {
      id: run.id,
      status: run.status,
      input: run.input,
      output: run.output,
      error: run.error,
      triggeredBy: run.triggeredBy,
      createdAt: run.createdAt,
      finishedAt: run.finishedAt,
    },
    workflow: workflow
      ? { name: workflow.name, graph: workflow.graph }
      : null,
    events,
  });
});

export default router;
