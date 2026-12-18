import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  type Node,
  type Edge,
  ReactFlowProvider,
} from "@xyflow/react";
import { ArrowLeft, GitFork, Share2, Check, Copy, GitCompare, Coins } from "lucide-react";
import { formatCost, formatTokens } from "@/lib/cost";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useGetRun, useGetWorkflow } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useState as useReactState } from "react";
import {
  nodeTypes,
  type AgentForgeNode,
  type AgentForgeNodeData,
  type NodeStatus,
  type RunEvent,
} from "./studio";
import { useShareNudge } from "./share-nudge";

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
      n.id === nodeId ? { ...n, data: { ...n.data, status } } : n
    ),
  });
  const setIncomingAnimated = (color?: string): CanvasState => ({
    ...state,
    edges: state.edges.map((e) =>
      e.target === nodeId
        ? {
            ...e,
            animated: !!color,
            style: color ? { stroke: color, strokeWidth: 2 } : undefined,
          }
        : e
    ),
  });
  const setOutgoingAnimated = (color?: string): CanvasState => ({
    ...state,
    edges: state.edges.map((e) =>
      e.source === nodeId
        ? {
            ...e,
            animated: !!color,
            style: color ? { stroke: color, strokeWidth: 2 } : undefined,
          }
        : e
    ),
  });

  if (ev.type === "node.started") {
    let next = setNodeStatus("running");
    next = {
      ...next,
      edges: next.edges.map((e) =>
        e.target === nodeId
          ? { ...e, animated: true, style: { stroke: "#f97316", strokeWidth: 2 } }
          : e
      ),
    };
    return next;
  }
  if (ev.type === "node.finished") {
    let next = setNodeStatus("finished");
    next = setIncomingAnimated(undefined);
    // briefly highlight outgoing edges as the data flows forward
    next = {
      ...next,
      edges: next.edges.map((e) =>
        e.source === nodeId
          ? { ...e, animated: true, style: { stroke: "#10b981", strokeWidth: 2 } }
          : e
      ),
    };
    return next;
  }
  if (ev.type === "node.error") {
    let next = setNodeStatus("error");
    next = setIncomingAnimated(undefined);
    return next;
  }
  if (ev.type === "orchestrator.iteration") {
    const cur = Number(ev.data?.iteration ?? 0);
    const max = Number(ev.data?.maxIterations ?? 0);
    return {
      ...state,
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? {
              ...n,
              data: {
                ...n.data,
                iteration: { current: cur, max },
                routedChildLabel: undefined,
              },
            }
          : n
      ),
    };
  }
  if (ev.type === "orchestrator.routed") {
    const childLabel = String(ev.data?.toChildLabel ?? "");
    const childId = ev.data?.toChildId ? String(ev.data.toChildId) : undefined;
    return {
      ...state,
      nodes: state.nodes.map((n) =>
        n.id === nodeId
          ? { ...n, data: { ...n.data, routedChildLabel: childLabel } }
          : n
      ),
      edges: state.edges.map((edge) => {
        if (edge.source !== nodeId) return edge;
        if (childId && edge.target === childId) {
          return { ...edge, animated: true, style: { stroke: "#a855f7", strokeWidth: 2.5 } };
        }
        return { ...edge, animated: false, style: undefined };
      }),
    };
  }
  return state;
}

function clearAnimations(state: CanvasState): CanvasState {
  return {
    ...state,
    edges: state.edges.map((e) => ({ ...e, animated: false, style: undefined })),
  };
}

async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const msg =
      (body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : null) ?? `Request failed: ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

interface PeerRun {
  id: string;
  status: string;
  createdAt: string;
}

function RunActions({
  runId,
  workflowId,
  isFinished,
  onForked,
}: {
  runId: string;
  workflowId: string;
  isFinished: boolean;
  onForked: (newRunId: string) => void;
}) {
  const { toast } = useToast();
  const [, setLocation] = useLocation();
  const [forking, setForking] = useReactState(false);
  const [shareUrl, setShareUrl] = useReactState<string | null>(null);
  const [sharing, setSharing] = useReactState(false);
  const [copied, setCopied] = useReactState(false);
  const [peers, setPeers] = useReactState<PeerRun[]>([]);

  // Lazy-load peers when the user opens the Compare menu — avoids a wasted
  // request on every run-detail visit.
  const loadPeers = async () => {
    if (peers.length > 0) return;
    try {
      const rows = await api<PeerRun[]>(`/workflows/${workflowId}/runs`);
      setPeers(rows.filter((r) => r.id !== runId).slice(0, 20));
    } catch {
      /* silent — picker just stays empty */
    }
  };

  const onFork = async () => {
    setForking(true);
    try {
      const r = await api<{ id: string }>(`/runs/${runId}/fork`, {
        method: "POST",
      });
      toast({ title: "Forked — running with the same input" });
      onForked(r.id);
    } catch (err) {
      toast({
        title: "Fork failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setForking(false);
    }
  };

  const onShare = async () => {
    setSharing(true);
    try {
      const r = await api<{ shareToken: string }>(`/runs/${runId}/share`, {
        method: "POST",
      });
      const url = `${window.location.origin}${import.meta.env.BASE_URL}r/${r.shareToken}`;
      setShareUrl(url);
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      toast({ title: "Public link copied to clipboard" });
    } catch (err) {
      toast({
        title: "Share failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setSharing(false);
    }
  };

  const onUnshare = async () => {
    try {
      await api(`/runs/${runId}/share`, { method: "DELETE" });
      setShareUrl(null);
      toast({ title: "Public link revoked" });
    } catch (err) {
      toast({
        title: "Revoke failed",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  return (
    <div className="flex items-center gap-2" data-testid="run-actions">
      {shareUrl && (
        <div className="hidden md:flex items-center gap-1 bg-muted rounded-md pl-3 pr-1 py-1 text-xs font-mono max-w-[280px]">
          <span className="truncate" data-testid="share-url-display">
            {shareUrl}
          </span>
          <Button
            size="icon"
            variant="ghost"
            className="h-6 w-6"
            onClick={() => {
              navigator.clipboard.writeText(shareUrl);
              setCopied(true);
              setTimeout(() => setCopied(false), 1800);
            }}
            data-testid="copy-share-url"
          >
            {copied ? (
              <Check className="h-3.5 w-3.5 text-emerald-500" />
            ) : (
              <Copy className="h-3.5 w-3.5" />
            )}
          </Button>
        </div>
      )}
      {shareUrl ? (
        <Button
          variant="outline"
          size="sm"
          onClick={onUnshare}
          data-testid="unshare-button"
        >
          <Share2 className="h-4 w-4 mr-1" />
          Revoke
        </Button>
      ) : (
        <Button
          variant="outline"
          size="sm"
          onClick={onShare}
          disabled={sharing}
          data-testid="share-button"
        >
          <Share2 className="h-4 w-4 mr-1" />
          {sharing ? "Sharing..." : "Share"}
        </Button>
      )}
      <Button
        variant="outline"
        size="sm"
        onClick={onFork}
        disabled={forking || !isFinished}
        title={isFinished ? "Re-run with the same input" : "Wait for run to finish"}
        data-testid="fork-button"
      >
        <GitFork className="h-4 w-4 mr-1" />
        {forking ? "Forking..." : "Fork"}
      </Button>
      <DropdownMenu onOpenChange={(open) => open && loadPeers()}>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" data-testid="compare-button">
            <GitCompare className="h-4 w-4 mr-1" />
            Compare
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="end"
          className="max-h-72 overflow-auto"
          data-testid="compare-menu"
        >
          {peers.length === 0 ? (
            <DropdownMenuItem disabled>No other runs yet</DropdownMenuItem>
          ) : (
            peers.map((p) => (
              <DropdownMenuItem
                key={p.id}
                onClick={() =>
                  setLocation(
                    `/workflows/${workflowId}/runs/${runId}/diff/${p.id}`,
                  )
                }
                data-testid={`compare-with-${p.id}`}
              >
                <Badge
                  variant={
                    p.status === "succeeded"
                      ? "default"
                      : p.status === "failed"
                        ? "destructive"
                        : "secondary"
                  }
                  className="mr-2"
                >
                  {p.status}
                </Badge>
                <span className="font-mono text-xs mr-2">
                  {p.id.slice(0, 8)}
                </span>
                <span className="text-xs text-muted-foreground">
                  {format(new Date(p.createdAt), "MMM d HH:mm")}
                </span>
              </DropdownMenuItem>
            ))
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

function RunCanvas({ runId, workflowId }: { runId: string; workflowId: string }) {
  const [, setLocation] = useLocation();
  const { data: run, isLoading: runLoading } = useGetRun(runId);
  const { data: workflow, isLoading: workflowLoading } = useGetWorkflow(workflowId);
  const [liveEvents, setLiveEvents] = useState<RunEvent[]>([]);

  // GTM hook: nudge the user to share at the moment of delight (running→succeeded).
  useShareNudge(runId, run?.status, workflow?.name);

  // Subscribe to live SSE for any events that arrive after page load.
  useEffect(() => {
    if (!run || run.status !== "running") return;
    const basePath = import.meta.env.BASE_URL.replace(/\/$/, "");
    const url = `${basePath}/api/runs/${runId}/stream`;
    const es = new EventSource(url, { withCredentials: true });
    es.onmessage = (e) => {
      try {
        const ev = JSON.parse(e.data) as RunEvent;
        setLiveEvents((prev) => [...prev, ev]);
        if (ev.type === "run.finished" || ev.type === "run.failed") {
          es.close();
        }
      } catch {
        /* ignore malformed event */
      }
    };
    es.onerror = () => es.close();
    return () => es.close();
  }, [run, runId]);

  const allEvents: RunEvent[] = useMemo(() => {
    const persisted = (run?.events ?? []) as RunEvent[];
    // Dedup persisted vs live by seq
    const seen = new Set<number | string>();
    const merged: RunEvent[] = [];
    for (const ev of persisted) {
      const key = ev.seq ?? `${ev.type}:${ev.createdAt}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ev);
    }
    for (const ev of liveEvents) {
      const key = ev.seq ?? `${ev.type}:${ev.createdAt ?? Math.random()}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(ev);
    }
    return merged;
  }, [run?.events, liveEvents]);

  // Build canvas state by replaying the merged event stream over the workflow graph.
  const canvasState: CanvasState = useMemo(() => {
    const baseNodes: AgentForgeNode[] = ((workflow?.graph?.nodes as AgentForgeNode[]) ?? []).map(
      (n) => ({
        ...n,
        data: { ...(n.data as AgentForgeNodeData), status: "idle" as NodeStatus },
      })
    );
    const baseEdges: Edge[] = ((workflow?.graph?.edges as Edge[]) ?? []).map((e) => ({
      ...e,
      animated: false,
      markerEnd: e.markerEnd ?? { type: MarkerType.ArrowClosed },
    }));
    let state: CanvasState = { nodes: baseNodes, edges: baseEdges };
    for (const ev of allEvents) state = applyEvent(state, ev);
    if (run?.status && run.status !== "running") {
      state = clearAnimations(state);
    }
    return state;
  }, [workflow?.graph, allEvents, run?.status]);

  if (runLoading || workflowLoading) {
    return (
      <div className="p-8">
        <Skeleton className="h-full w-full" />
      </div>
    );
  }
  if (!run) return <div className="p-8">Run not found.</div>;

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      <div className="h-14 border-b flex items-center justify-between px-4 shrink-0 bg-card">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation(`/workflows/${workflowId}`)}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="flex items-center gap-3">
            <h1 className="font-bold text-lg">Run Detail</h1>
            <span className="text-sm text-muted-foreground font-mono">{run.id}</span>
            <Badge
              data-testid="run-status-badge"
              variant={
                run.status === "succeeded"
                  ? "default"
                  : run.status === "failed"
                  ? "destructive"
                  : "secondary"
              }
            >
              {run.status}
            </Badge>
            {(run.costUsd != null || run.outputTokens != null) && (
              <span
                className="hidden md:inline-flex items-center gap-1 text-xs font-mono bg-muted px-2 py-1 rounded-md text-muted-foreground"
                data-testid="run-cost-badge"
                title="Estimated cost / total tokens for this run"
              >
                <Coins className="h-3 w-3" />
                {formatCost(run.costUsd)} ·{" "}
                {formatTokens(
                  (run.inputTokens ?? 0) + (run.outputTokens ?? 0),
                )}
              </span>
            )}
          </div>
        </div>
        <RunActions
          runId={runId}
          workflowId={workflowId}
          isFinished={run.status !== "running"}
          onForked={(newRunId) =>
            setLocation(`/workflows/${workflowId}/runs/${newRunId}`)
          }
        />
      </div>

      <div className="flex-1 flex flex-col overflow-auto">
        <div
          className="h-[360px] border-b shrink-0 bg-zinc-50 dark:bg-zinc-950 relative"
          data-testid="run-canvas"
        >
          <ReactFlow
            nodes={canvasState.nodes as Node[]}
            edges={canvasState.edges}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            nodesDraggable={false}
            nodesConnectable={false}
            elementsSelectable={false}
            zoomOnScroll={false}
            panOnDrag
          >
            <Background color="#999" gap={18} />
            <Controls showInteractive={false} />
          </ReactFlow>
          {canvasState.nodes.length === 0 && (
            <div className="absolute inset-0 flex items-center justify-center text-muted-foreground italic pointer-events-none">
              This workflow has no nodes.
            </div>
          )}
        </div>

        <div className="flex-1 p-8 max-w-5xl mx-auto w-full space-y-8">
          <div>
            <h3 className="font-bold text-lg mb-4">Input</h3>
            <pre className="p-4 bg-muted rounded-xl font-mono text-sm overflow-auto whitespace-pre-wrap">
              {run.input}
            </pre>
          </div>

          <div>
            <h3 className="font-bold text-lg mb-4">Event Timeline</h3>
            <div className="space-y-2">
              {allEvents.map((ev, i) => (
                <div key={i} className="flex gap-4 p-3 border rounded-lg bg-card text-sm">
                  <div className="w-24 shrink-0 font-mono text-xs text-muted-foreground">
                    {format(new Date(ev.createdAt ?? Date.now()), "HH:mm:ss.SSS")}
                  </div>
                  <div className="w-40 shrink-0 font-semibold">
                    {ev.type}
                    {ev.nodeId ? (
                      <span className="ml-1 text-xs text-muted-foreground font-mono">
                        {ev.nodeId.slice(0, 8)}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex-1 font-mono text-xs overflow-hidden text-ellipsis whitespace-nowrap">
                    {JSON.stringify(ev.data ?? {})}
                  </div>
                </div>
              ))}
              {allEvents.length === 0 && <div className="text-muted-foreground">No events recorded.</div>}
            </div>
          </div>

          <div>
            <h3 className="font-bold text-lg mb-4">Final Output</h3>
            <div
              data-testid="run-final-output"
              className={`p-6 rounded-xl border ${run.status === "failed" ? "bg-red-50/50 border-red-200 dark:bg-red-900/10 dark:border-red-900" : "bg-emerald-50/40 border-emerald-200 dark:bg-emerald-900/10 dark:border-emerald-900"}`}
            >
              {run.output ? (
                <pre className="font-mono text-sm whitespace-pre-wrap">{run.output}</pre>
              ) : run.error ? (
                <pre className="font-mono text-sm text-red-600 whitespace-pre-wrap">{run.error}</pre>
              ) : (
                <div className="text-muted-foreground italic">Running...</div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function WorkflowRun({ params }: { params: { id: string; runId: string } }) {
  return (
    <ReactFlowProvider>
      <RunCanvas workflowId={params.id} runId={params.runId} />
    </ReactFlowProvider>
  );
}
