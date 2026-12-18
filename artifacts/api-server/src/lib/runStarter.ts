import { eq } from "drizzle-orm";
import {
  db,
  runsTable,
  workflowVersionsTable,
  type Workflow,
  type WorkflowGraph,
} from "@workspace/db";
import { executeWorkflow } from "./executor";
import { validateGraph, type Graph } from "./validateGraph";
import { logger } from "./logger";

export type TriggerSource = "manual" | "webhook" | "cron";

/**
 * Which graph to execute against:
 *   - "draft": the live workflowsTable.graph (whatever the studio shows now).
 *   - "published": the snapshot pointed to by workflowsTable.publishedVersionId.
 *
 * Triggered runs (cron, webhook) MUST use "published" so editing the draft
 * mid-flight can never affect a scheduled fire. Manual runs from the studio
 * default to "draft" so authors can iterate without publishing every change.
 */
export type RunVersionMode = "draft" | "published";

export interface StartRunOpts {
  workflow: Workflow;
  userId: string;
  input: string;
  triggeredBy: TriggerSource;
  triggerId?: string | null;
  forkedFromRunId?: string | null;
  /** Defaults to "draft" for manual, "published" for cron/webhook. */
  version?: RunVersionMode;
}

export interface StartRunResult {
  ok: true;
  run: typeof runsTable.$inferSelect;
}

export interface StartRunError {
  ok: false;
  status: number;
  error: string;
  details?: unknown;
}

function defaultVersionFor(triggeredBy: TriggerSource): RunVersionMode {
  return triggeredBy === "manual" ? "draft" : "published";
}

/**
 * Single entrypoint for kicking off a workflow run, regardless of whether the
 * caller is the manual /runs route, a webhook, or the cron scheduler. Centralises
 * graph resolution (draft vs published snapshot), validation, run-row creation,
 * and background executor dispatch so all four call sites stay in lockstep.
 */
export async function startRun(
  opts: StartRunOpts,
): Promise<StartRunResult | StartRunError> {
  const versionMode = opts.version ?? defaultVersionFor(opts.triggeredBy);

  let graph: WorkflowGraph;
  let versionId: string | null = null;

  if (versionMode === "published") {
    if (!opts.workflow.publishedVersionId) {
      return {
        ok: false,
        status: 409,
        error:
          "Workflow has no published version. Publish from the studio before running this trigger.",
      };
    }
    const [version] = await db
      .select()
      .from(workflowVersionsTable)
      .where(eq(workflowVersionsTable.id, opts.workflow.publishedVersionId));
    if (!version) {
      // Pointer points at a deleted row — shouldn't happen unless something
      // bypassed the schema, but fail loudly rather than silently fall back.
      return {
        ok: false,
        status: 500,
        error: "Published version pointer is dangling. Re-publish the workflow.",
      };
    }
    graph = version.graph;
    versionId = version.id;
  } else {
    graph = opts.workflow.graph;
  }

  const errors = validateGraph(graph as Graph);
  if (errors.length > 0) {
    return {
      ok: false,
      status: 400,
      error: "Workflow graph is not runnable.",
      details: errors,
    };
  }

  const [run] = await db
    .insert(runsTable)
    .values({
      workflowId: opts.workflow.id,
      userId: opts.userId,
      status: "running",
      input: opts.input,
      triggeredBy: opts.triggeredBy,
      triggerId: opts.triggerId ?? null,
      versionId,
      forkedFromRunId: opts.forkedFromRunId ?? null,
    })
    .returning();

  // Build a workflow-shaped object that carries the resolved graph so the
  // executor never has to re-decide which graph to run.
  const resolvedWorkflow: Workflow = { ...opts.workflow, graph };

  // Fire-and-forget. Executor catches its own errors and persists run.failed,
  // but we still log unhandled rejections defensively.
  executeWorkflow(run.id, resolvedWorkflow, opts.userId, opts.input).catch((err) => {
    logger.error(
      { err, runId: run.id, triggeredBy: opts.triggeredBy, versionMode },
      "Workflow execution crashed",
    );
  });

  return { ok: true, run };
}
