import { useEffect, useMemo, useState } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  ReactFlowProvider,
  type Node,
  type Edge,
} from "@xyflow/react";
import { ExternalLink, Sparkles } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { Button } from "@/components/ui/button";
import { format } from "date-fns";
import { StatusPill, triggerText } from "@/components/run/StatusPill";
import { isDemoRun } from "@/lib/run-view";
import {
  nodeTypes,
  type AgentForgeNode,
  type AgentForgeNodeData,
  type NodeStatus,
  type RunEvent,
} from "./workflows/studio";

interface CanvasState {
  nodes: AgentForgeNode[];
  edges: Edge[];
}

function applyEvent(state: CanvasState, ev: RunEvent): CanvasState {
  const nodeId = ev.nodeId ?? undefined;
  if (!nodeId) return state;
  const setNodeStatus = (status: NodeStatus): CanvasState => ({
    ...state,
    nodes: state.nodes.map((n) =>
      n.id === nodeId ? { ...n, data: { ...n.data, status } } : n,
    ),
  });
  // Event names match what executor.ts emits: started/finished/error.
  if (ev.type === "node.started") return setNodeStatus("running");
  if (ev.type === "node.finished") return setNodeStatus("finished");
  if (ev.type === "node.error") return setNodeStatus("error");
  return state;
}

interface PublicRunResponse {
  run: {
    id: string;
    status: string;
    input: string;
    output: string | null;
    error: string | null;
    triggeredBy: string;
    createdAt: string;
    finishedAt: string | null;
  };
  workflow: { name: string; graph: { nodes: AgentForgeNode[]; edges: Edge[] } } | null;
  events: RunEvent[];
}

export default function PublicRun({ params }: { params: { token: string } }) {
  const token = params.token;
  const [data, setData] = useState<PublicRunResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${import.meta.env.BASE_URL}api/public/runs/${token}`,
        );
        if (!res.ok) {
          const body = await res.text();
          throw new Error(
            res.status === 404
              ? "This shared run is not available. The owner may have revoked access."
              : `Failed to load run (${res.status}): ${body}`,
          );
        }
        const json = (await res.json()) as PublicRunResponse;
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled)
          setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  const canvasState: CanvasState = useMemo(() => {
    if (!data?.workflow) return { nodes: [], edges: [] };
    const baseNodes: AgentForgeNode[] = (
      data.workflow.graph.nodes ?? []
    ).map((n) => ({
      ...n,
      data: { ...(n.data as AgentForgeNodeData), status: "idle" as NodeStatus },
    }));
    const baseEdges: Edge[] = (data.workflow.graph.edges ?? []).map((e) => ({
      ...e,
      markerEnd: e.markerEnd ?? { type: MarkerType.ArrowClosed },
    }));
    let s: CanvasState = { nodes: baseNodes, edges: baseEdges };
    for (const ev of data.events) s = applyEvent(s, ev);
    // A stopped run records no closing event; nothing should look busy.
    if (data.run.status !== "running") {
      s = {
        ...s,
        nodes: s.nodes.map((n) =>
          n.data.status === "running" ? { ...n, data: { ...n.data, status: "idle" as NodeStatus } } : n,
        ),
      };
    }
    return s;
  }, [data]);

  if (loading) {
    return (
      <div className="min-h-screen bg-background p-8">
        <Skeleton className="h-full w-full min-h-[600px]" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-8">
        <div className="max-w-md text-center space-y-4">
          <h1 className="text-2xl font-bold">Run not available</h1>
          <p className="text-muted-foreground">{error}</p>
          <Button asChild>
            <a href={import.meta.env.BASE_URL}>Open AgentForge</a>
          </Button>
        </div>
      </div>
    );
  }

  const { run, workflow, events } = data;
  const demo = isDemoRun(events);

  return (
    <div
      className="min-h-screen bg-background flex flex-col"
      data-testid="public-run-page"
    >
      <header className="h-14 border-b flex items-center justify-between px-4 sm:px-6 bg-card">
        <div className="flex items-center gap-3">
          <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="" className="h-5 w-5" />
          <span className="font-bold">AgentForge</span>
          <span className="text-muted-foreground hidden sm:inline">·</span>
          <span className="text-sm text-muted-foreground hidden sm:inline">Shared run</span>
        </div>
        <Button size="sm" asChild>
          <a
            href={import.meta.env.BASE_URL}
            data-testid="public-cta-build-yours"
          >
            Build yours <ExternalLink className="ml-1 h-3 w-3" />
          </a>
        </Button>
      </header>

      <div className="flex-1 flex flex-col overflow-auto">
        <div className="px-6 py-5 border-b bg-card">
          <div className="max-w-5xl mx-auto flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-bold" data-testid="public-run-title">
                {workflow?.name ?? "Workflow run"}
              </h1>
              <p className="text-xs text-muted-foreground mt-1">
                Ran {format(new Date(run.createdAt), "MMM d, yyyy h:mm a")} ·{" "}
                {triggerText(run.triggeredBy)}
              </p>
            </div>
            <StatusPill status={run.status} testId="public-run-status" />
          </div>
        </div>

        {demo && (
          <div
            className="flex items-center gap-2 px-6 py-2 text-sm bg-amber-50 text-amber-800 border-b border-amber-200"
            data-testid="public-demo-label"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">Demo run, sample responses.</span>{" "}
              This run used the built-in demo model, so the answer below is made-up sample text.
            </span>
          </div>
        )}

        <div
          className="h-[420px] border-b shrink-0 bg-zinc-50 dark:bg-zinc-950"
          data-testid="public-run-canvas"
        >
          <ReactFlowProvider>
            <ReactFlow
              nodes={canvasState.nodes as Node[]}
              edges={canvasState.edges}
              nodeTypes={nodeTypes}
              fitView
              fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
              // React Flow stops zooming out at 0.5 by default, which cuts the
              // graph off on a phone.
              minZoom={0.2}
              nodesDraggable={false}
              nodesConnectable={false}
              elementsSelectable={false}
              proOptions={{ hideAttribution: true }}
            >
              <Background />
              <Controls showInteractive={false} />
            </ReactFlow>
          </ReactFlowProvider>
        </div>

        <div className="max-w-5xl mx-auto w-full p-6 space-y-6">
          <section>
            <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-2">
              Input
            </h2>
            <pre
              className="bg-muted p-4 rounded-lg text-sm whitespace-pre-wrap break-words"
              data-testid="public-run-input"
            >
              {run.input || <span className="text-muted-foreground">(empty)</span>}
            </pre>
          </section>

          {run.output && (
            <section>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                {demo ? "Answer (sample text)" : "Answer"}
              </h2>
              <pre
                className="bg-muted p-4 rounded-lg text-sm whitespace-pre-wrap break-words"
                data-testid="public-run-output"
              >
                {run.output}
              </pre>
            </section>
          )}

          {run.status === "cancelled" && (
            <p className="text-sm text-muted-foreground" data-testid="public-run-stopped">
              Stopped before it finished.
            </p>
          )}

          {run.error && run.status !== "cancelled" && (
            <section>
              <h2 className="text-sm font-semibold uppercase tracking-wider text-red-500 mb-2">
                Error
              </h2>
              <pre className="bg-red-500/10 border border-red-500/20 p-4 rounded-lg text-sm whitespace-pre-wrap text-red-400">
                {run.error}
              </pre>
            </section>
          )}

          <section className="text-xs text-muted-foreground border-t pt-4">
            Rebuilt from {events.length} recorded event{events.length === 1 ? "" : "s"}. Made with{" "}
            <a
              href={import.meta.env.BASE_URL}
              className="text-primary hover:underline"
            >
              AgentForge
            </a>
            .
          </section>
        </div>
      </div>
    </div>
  );
}
