import { Router, type IRouter } from "express";
import { and, eq, inArray } from "drizzle-orm";
import {
  db,
  runsTable,
  workflowsTable,
  type RunEvent,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { loadRunEvents } from "../lib/executor";

const router: IRouter = Router();

interface NodeSummary {
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  status: "idle" | "running" | "finished" | "error" | "stopped";
  input: unknown;
  output: unknown;
  error: string | null;
}

function emptySummary(): NodeSummary {
  return {
    startedAt: null,
    finishedAt: null,
    durationMs: null,
    status: "idle",
    input: null,
    output: null,
    error: null,
  };
}

/**
 * Reduce a run's event stream into one summary per node id. We trust the
 * executor's emit ordering: node.started carries the input, node.finished
 * carries the output, node.error carries the error. Duration = finished - started.
 *
 * Multiple started/finished pairs for the same node (e.g. orchestrator child
 * re-routing) collapse to last-write-wins, which matches what the user sees
 * in the canvas.
 *
 * A stopped run records no closing event for the steps it cut off, so once
 * the run has ended a step that is still open reads as stopped.
 */
function summarizeRun(events: RunEvent[], runEnded: boolean): Record<string, NodeSummary> {
  const out: Record<string, NodeSummary> = {};
  for (const ev of events) {
    if (!ev.nodeId) continue;
    const s = (out[ev.nodeId] ??= emptySummary());
    const ts =
      ev.createdAt instanceof Date
        ? ev.createdAt.toISOString()
        : String(ev.createdAt);
    if (ev.type === "node.started") {
      // Re-emit (e.g. orchestrator re-routes to the same child node) means the
      // previous attempt is no longer authoritative. Reset terminal fields so
      // a stale error/output from attempt N doesn't leak into attempt N+1.
      s.startedAt = ts;
      s.finishedAt = null;
      s.durationMs = null;
      s.output = null;
      s.error = null;
      s.status = "running";
      s.input = (ev.data as { input?: unknown })?.input ?? null;
    } else if (ev.type === "node.finished") {
      s.finishedAt = ts;
      s.status = "finished";
      s.output = (ev.data as { output?: unknown })?.output ?? null;
      if (s.startedAt) {
        s.durationMs =
          new Date(ts).getTime() - new Date(s.startedAt).getTime();
      }
    } else if (ev.type === "node.error") {
      s.finishedAt = ts;
      s.status = "error";
      s.error =
        ((ev.data as { error?: unknown })?.error as string | undefined) ??
        "Unknown error";
      if (s.startedAt) {
        s.durationMs =
          new Date(ts).getTime() - new Date(s.startedAt).getTime();
      }
    }
  }
  if (runEnded) {
    for (const s of Object.values(out)) if (s.status === "running") s.status = "stopped";
  }
  return out;
}

interface DiffNode {
  nodeId: string;
  label: string;
  type: string;
  changed: boolean;
  a: NodeSummary;
  b: NodeSummary;
}

router.get(
  "/workflows/:id/runs/:a/diff/:b",
  requireAuth,
  async (req, res): Promise<void> => {
    const workflowId = String(req.params.id);
    const aId = String(req.params.a);
    const bId = String(req.params.b);

    if (aId === bId) {
      res
        .status(400)
        .json({ error: "Cannot diff a run against itself" });
      return;
    }

    const [workflow] = await db
      .select()
      .from(workflowsTable)
      .where(
        and(
          eq(workflowsTable.id, workflowId),
          eq(workflowsTable.userId, req.userId!),
        ),
      );
    if (!workflow) {
      res.status(404).json({ error: "Workflow not found" });
      return;
    }

    const runs = await db
      .select()
      .from(runsTable)
      .where(
        and(
          inArray(runsTable.id, [aId, bId]),
          eq(runsTable.workflowId, workflowId),
          eq(runsTable.userId, req.userId!),
        ),
      );
    const runA = runs.find((r) => r.id === aId);
    const runB = runs.find((r) => r.id === bId);
    if (!runA || !runB) {
      // 404 covers ownership + same-workflow + existence in one — no oracle.
      res.status(404).json({
        error: "One or both runs not found in this workflow",
      });
      return;
    }

    const [eventsA, eventsB] = await Promise.all([
      loadRunEvents(aId),
      loadRunEvents(bId),
    ]);
    const sumA = summarizeRun(eventsA, runA.status !== "running");
    const sumB = summarizeRun(eventsB, runB.status !== "running");

    type GraphNode = {
      id: string;
      type?: string;
      data?: { label?: string };
    };
    const graphNodes = (workflow.graph as { nodes?: GraphNode[] })?.nodes ?? [];

    const perNode: DiffNode[] = graphNodes.map((n) => {
      const a = sumA[n.id] ?? emptySummary();
      const b = sumB[n.id] ?? emptySummary();
      const changed =
        a.status !== b.status ||
        JSON.stringify(a.output) !== JSON.stringify(b.output) ||
        JSON.stringify(a.input) !== JSON.stringify(b.input) ||
        a.error !== b.error;
      return {
        nodeId: n.id,
        label: n.data?.label ?? n.id,
        type: n.type ?? "unknown",
        changed,
        a,
        b,
      };
    });

    res.json({
      workflow: { id: workflow.id, name: workflow.name, graph: workflow.graph },
      runA: {
        id: runA.id,
        status: runA.status,
        input: runA.input,
        output: runA.output,
        error: runA.error,
        createdAt: runA.createdAt,
        finishedAt: runA.finishedAt,
        triggeredBy: runA.triggeredBy,
        forkedFromRunId: runA.forkedFromRunId,
      },
      runB: {
        id: runB.id,
        status: runB.status,
        input: runB.input,
        output: runB.output,
        error: runB.error,
        createdAt: runB.createdAt,
        finishedAt: runB.finishedAt,
        triggeredBy: runB.triggeredBy,
        forkedFromRunId: runB.forkedFromRunId,
      },
      nodes: perNode,
      demo: [...eventsA, ...eventsB].some(
        (e) => e.type === "run.started" && (e.data as { demo?: unknown } | null)?.demo === true,
      ),
    });
  },
);

export default router;
