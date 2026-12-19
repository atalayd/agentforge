import { MarkerType, type Edge } from "@xyflow/react";
import type { AgentForgeNode, AgentForgeNodeData, NodeStatus, RunEvent } from "@/pages/workflows/studio";

/**
 * Everything on the run page is derived from the run's event list, so a live
 * run, a finished run and a replay all render through the same code.
 */

export type Usage = { inputTokens: number; outputTokens: number; costUsd: number };

/** "stopped": the step was still going when the run was stopped or cut off. */
export type StepStatus = NodeStatus | "stopped";

export type StepItem = {
  kind: "step";
  key: string;
  nodeId: string;
  label: string;
  nodeType: string;
  status: StepStatus;
  text: string;
  output: string | null;
  error: string | null;
  viaOrchestrator: string | null;
  startedAt: number | null;
  finishedAt: number | null;
};

export type RouteItem = {
  kind: "route";
  key: string;
  from: string;
  to: string;
};

export type LogItem = StepItem | RouteItem;

type EdgeState = "idle" | "active" | "done";

const TOKEN_TAIL = 400;

function str(v: unknown): string {
  return typeof v === "string" ? v : "";
}

function timeOf(ev: RunEvent): number | null {
  if (ev.createdAt == null) return null;
  const t = new Date(ev.createdAt).getTime();
  return Number.isNaN(t) ? null : t;
}

export function isTerminal(ev: RunEvent): boolean {
  return ev.type === "run.finished" || ev.type === "run.failed" || ev.type === "stream.end";
}

/** Highest usage totals seen so far. Usage events carry running totals. */
export function usageFrom(events: RunEvent[]): Usage | null {
  let latest: Usage | null = null;
  for (const ev of events) {
    const u =
      ev.type === "usage"
        ? ev.data
        : ev.type === "run.finished" || ev.type === "run.failed"
          ? (ev.data?.usage as Record<string, unknown> | undefined)
          : undefined;
    if (!u) continue;
    latest = {
      inputTokens: Number(u.inputTokens ?? 0),
      outputTokens: Number(u.outputTokens ?? 0),
      costUsd: Number(u.costUsd ?? 0),
    };
  }
  return latest;
}

export function isDemoRun(events: RunEvent[]): boolean {
  return events.some((ev) => ev.type === "run.started" && ev.data?.demo === true);
}

/**
 * `runEnded` is for a run whose status says it is over even though its events
 * do not: a stopped run records no closing event.
 */
export function buildCanvas(
  graphNodes: AgentForgeNode[],
  graphEdges: Edge[],
  events: RunEvent[],
  runEnded = false,
): { nodes: AgentForgeNode[]; edges: Edge[] } {
  const data = new Map<string, AgentForgeNodeData>();
  for (const n of graphNodes) {
    data.set(n.id, { ...n.data, status: "idle", tokens: "", tokenCount: 0, iteration: undefined, routedChildLabel: undefined, runModel: undefined });
  }
  const edgeState = new Map<string, EdgeState>();
  const patch = (id: string, p: Partial<AgentForgeNodeData>) => {
    const cur = data.get(id);
    if (cur) data.set(id, { ...cur, ...p });
  };
  const setEdges = (match: (e: Edge) => boolean, state: EdgeState) => {
    for (const e of graphEdges) if (match(e)) edgeState.set(e.id, state);
  };

  let ended = runEnded;
  for (const ev of events) {
    const id = ev.nodeId ?? "";
    switch (ev.type) {
      case "node.started": {
        patch(id, { status: "running", tokens: "", tokenCount: 0, runModel: str(ev.data?.model) || undefined });
        const via = str(ev.data?.viaOrchestrator);
        setEdges((e) => e.target === id && (!via || e.source === via), "active");
        break;
      }
      case "token": {
        const cur = data.get(id);
        if (!cur) break;
        const tokens = ((cur.tokens ?? "") + str(ev.data?.delta)).slice(-TOKEN_TAIL);
        patch(id, { tokens, tokenCount: (cur.tokenCount ?? 0) + 1 });
        break;
      }
      case "node.finished":
        patch(id, { status: "finished" });
        setEdges((e) => e.target === id, "done");
        break;
      case "node.error":
        patch(id, { status: "error" });
        setEdges((e) => e.target === id && edgeState.get(e.id) === "active", "idle");
        break;
      case "orchestrator.iteration":
        patch(id, {
          iteration: { current: Number(ev.data?.iteration ?? 0), max: Number(ev.data?.maxIterations ?? 0) },
          routedChildLabel: undefined,
        });
        break;
      case "orchestrator.routed":
        patch(id, { routedChildLabel: str(ev.data?.toChildLabel) });
        break;
      case "run.finished":
      case "run.failed":
      case "stream.end":
        ended = true;
        break;
    }
  }

  const nodes = graphNodes.map((n) => {
    const d = data.get(n.id) ?? n.data;
    // A run that ended leaves nothing spinning, even if it was cut short.
    const status = ended && d.status === "running" ? "idle" : d.status;
    return { ...n, data: { ...d, status, routedChildLabel: ended ? undefined : d.routedChildLabel } };
  });
  const edges = graphEdges.map((e) => {
    const raw = edgeState.get(e.id) ?? "idle";
    const state = ended && raw === "active" ? "idle" : raw;
    return {
      ...e,
      animated: state === "active",
      className: state === "active" ? "af-edge-active" : state === "done" ? "af-edge-done" : undefined,
      style: undefined,
      markerEnd: e.markerEnd ?? { type: MarkerType.ArrowClosed },
    };
  });
  return { nodes, edges };
}

/** The readable step log: one entry per agent or tool call, plus routing notes. */
export function buildLog(events: RunEvent[], labels: Map<string, string>, runEnded = false): LogItem[] {
  const items: LogItem[] = [];
  const open = new Map<string, number>();
  const labelOf = (id: string | null | undefined, fallback?: unknown) =>
    str(fallback) || (id ? labels.get(id) : undefined) || id || "step";

  for (const ev of events) {
    const id = ev.nodeId ?? "";
    if (ev.type === "node.started") {
      const nodeType = str(ev.data?.type);
      if (nodeType === "input" || nodeType === "output") continue;
      open.set(id, items.length);
      items.push({
        kind: "step",
        key: `step-${ev.seq ?? items.length}`,
        nodeId: id,
        label: labelOf(id, ev.data?.label),
        nodeType,
        status: "running",
        text: "",
        output: null,
        error: null,
        viaOrchestrator: str(ev.data?.viaOrchestrator) || null,
        startedAt: timeOf(ev),
        finishedAt: null,
      });
      continue;
    }
    const idx = open.get(id);
    const step = idx == null ? null : (items[idx] as StepItem);
    if (ev.type === "token" && step) {
      step.text += str(ev.data?.delta);
    } else if (ev.type === "node.finished" && step) {
      step.status = "finished";
      step.output = str(ev.data?.output) || null;
      step.finishedAt = timeOf(ev);
      open.delete(id);
    } else if (ev.type === "node.error" && step) {
      step.status = "error";
      step.error = str(ev.data?.error) || "This step failed.";
      step.finishedAt = timeOf(ev);
      open.delete(id);
    } else if (ev.type === "orchestrator.routed") {
      items.push({
        kind: "route",
        key: `route-${ev.seq ?? items.length}`,
        from: labelOf(id),
        to: labelOf(str(ev.data?.toChildId), ev.data?.toChildLabel),
      });
    }
  }
  // A step still open when the run ended was cut short: nothing should spin.
  if (runEnded || events.some(isTerminal)) {
    for (const idx of open.values()) (items[idx] as StepItem).status = "stopped";
  }
  return items;
}

export function runDurationMs(events: RunEvent[]): number | null {
  const start = events.find((e) => e.type === "run.started");
  const end = [...events].reverse().find((e) => e.type === "run.finished" || e.type === "run.failed");
  const a = start ? timeOf(start) : null;
  const b = end ? timeOf(end) : null;
  return a != null && b != null ? b - a : null;
}

/**
 * Delays for a replay, in ms, one per event. Gaps follow the recording but
 * are squeezed so a long run replays in a few seconds.
 */
export function replayDelays(events: RunEvent[]): number[] {
  return events.map((ev, i) => {
    if (i === 0) return 0;
    const a = timeOf(events[i - 1]);
    const b = timeOf(ev);
    const gap = a != null && b != null ? b - a : 30;
    return Math.max(8, Math.min(350, gap * 0.5));
  });
}
