import { useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import { ReactFlow, Background, Controls, type Node, type Edge, ReactFlowProvider } from "@xyflow/react";
import {
  ArrowLeft,
  Share2,
  Check,
  Copy,
  GitCompare,
  RotateCcw,
  Play,
  Square,
  Sparkles,
  Clock,
  Coins,
  Hash,
  ListChecks,
} from "lucide-react";
import { format } from "date-fns";
import {
  useGetRun,
  useGetWorkflow,
  useListAgents,
  getGetRunQueryKey,
  getListRunsQueryKey,
  getListWorkflowRunsQueryKey,
} from "@workspace/api-client-react";
import { formatCost } from "@/lib/cost";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useIsMobile } from "@/hooks/use-mobile";
import { AnimatedNumber } from "@/components/run/AnimatedNumber";
import { StepLog } from "@/components/run/StepLog";
import {
  buildCanvas,
  buildLog,
  isDemoRun,
  isTerminal,
  replayDelays,
  runDurationMs,
  usageFrom,
  type StepItem,
} from "@/lib/run-view";
import { nodeTypes, AgentLookupContext, agentLookupFrom, type AgentForgeNode, type RunEvent } from "./studio";

async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body: unknown = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    const msg =
      body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : `Request failed: ${res.status}`;
    throw new Error(msg);
  }
  return body as T;
}

type PeerRun = { id: string; status: string; createdAt: string };

const STATUS_STYLE: Record<string, string> = {
  running: "bg-orange-100 text-orange-700 border-orange-200",
  succeeded: "bg-emerald-100 text-emerald-700 border-emerald-200",
  failed: "bg-red-100 text-red-700 border-red-200",
  cancelled: "bg-zinc-100 text-zinc-600 border-zinc-200",
};

const STATUS_TEXT: Record<string, string> = {
  running: "Running",
  succeeded: "Finished",
  failed: "Failed",
  cancelled: "Stopped",
};

function StatusPill({ status }: { status: string }) {
  return (
    <span
      data-testid="run-status-badge"
      data-status={status}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLE[status] ?? STATUS_STYLE.cancelled}`}
    >
      {status === "running" && <span className="h-1.5 w-1.5 rounded-full bg-orange-500 af-dot-pulse" />}
      {status === "succeeded" && <Check className="h-3 w-3" />}
      {STATUS_TEXT[status] ?? status}
    </span>
  );
}

function Stat({ icon: Icon, label, children }: { icon: typeof Clock; label: string; children: React.ReactNode }) {
  return (
    <div className="rounded-lg border bg-card px-3 py-2.5 min-w-0">
      <div className="flex items-center gap-1.5 text-[11px] uppercase tracking-wide text-muted-foreground">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums truncate">{children}</div>
    </div>
  );
}

function ShareButton({ runId }: { runId: string }) {
  const { toast } = useToast();
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const copy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard access can be refused; the link stays visible in the menu.
    }
  };

  const share = async () => {
    setBusy(true);
    try {
      const r = await api<{ shareToken: string }>(`/runs/${runId}/share`, { method: "POST" });
      const link = `${window.location.origin}${import.meta.env.BASE_URL}r/${r.shareToken}`;
      setUrl(link);
      await copy(link);
      toast({ title: "Read-only link copied" });
    } catch (err) {
      toast({ title: "Could not share", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const revoke = async () => {
    try {
      await api(`/runs/${runId}/share`, { method: "DELETE" });
      setUrl(null);
      toast({ title: "Link turned off" });
    } catch (err) {
      toast({ title: "Could not turn off the link", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    }
  };

  if (!url) {
    return (
      <Button variant="outline" size="sm" onClick={share} disabled={busy} data-testid="share-button" className="gap-1.5">
        <Share2 className="h-4 w-4" />
        <span className="hidden sm:inline">{busy ? "Sharing..." : "Share"}</span>
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5" data-testid="share-button">
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Share2 className="h-4 w-4" />}
          <span className="hidden sm:inline">Shared</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <div className="px-2 py-1.5 text-xs font-mono truncate text-muted-foreground" data-testid="share-url-display">
          {url}
        </div>
        <DropdownMenuItem onClick={() => copy(url)} data-testid="copy-share-url">
          <Copy className="h-4 w-4 mr-2" /> Copy link
        </DropdownMenuItem>
        <DropdownMenuItem onClick={revoke} data-testid="unshare-button" className="text-destructive">
          Turn off link
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function CompareMenu({ runId, workflowId }: { runId: string; workflowId: string }) {
  const [, setLocation] = useLocation();
  const [peers, setPeers] = useState<PeerRun[] | null>(null);

  const load = async () => {
    try {
      const rows = await api<PeerRun[]>(`/workflows/${workflowId}/runs`);
      setPeers(rows.filter((r) => r.id !== runId).slice(0, 20));
    } catch {
      setPeers([]);
    }
  };

  return (
    <DropdownMenu onOpenChange={(open) => open && load()}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" data-testid="compare-button" className="gap-1.5">
          <GitCompare className="h-4 w-4" />
          <span className="hidden sm:inline">Compare</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-h-72 overflow-auto" data-testid="compare-menu">
        {peers === null ? (
          <DropdownMenuItem disabled>Loading runs...</DropdownMenuItem>
        ) : peers.length === 0 ? (
          <DropdownMenuItem disabled>Run it again first, then compare the two</DropdownMenuItem>
        ) : (
          peers.map((p) => (
            <DropdownMenuItem
              key={p.id}
              onClick={() => setLocation(`/workflows/${workflowId}/runs/${runId}/diff/${p.id}`)}
              data-testid={`compare-with-${p.id}`}
            >
              <Badge variant={p.status === "succeeded" ? "default" : p.status === "failed" ? "destructive" : "secondary"} className="mr-2">
                {p.status}
              </Badge>
              <span className="font-mono text-xs mr-2">{p.id.slice(0, 8)}</span>
              <span className="text-xs text-muted-foreground">{format(new Date(p.createdAt), "MMM d HH:mm")}</span>
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function mergeEvents(persisted: RunEvent[], live: RunEvent[]): RunEvent[] {
  const bySeq = new Map<number, RunEvent>();
  const extra: RunEvent[] = [];
  for (const ev of [...persisted, ...live]) {
    if (typeof ev.seq === "number" && ev.seq < Number.MAX_SAFE_INTEGER) bySeq.set(ev.seq, ev);
    else if (isTerminal(ev)) extra.push(ev);
  }
  return [...[...bySeq.values()].sort((a, b) => (a.seq ?? 0) - (b.seq ?? 0)), ...extra.slice(0, 1)];
}

function RunView({ runId, workflowId }: { runId: string; workflowId: string }) {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const reducedMotion = useReducedMotion();
  const { data: run, isLoading: runLoading } = useGetRun(runId);
  const { data: workflow, isLoading: workflowLoading } = useGetWorkflow(workflowId);
  const { data: agents } = useListAgents();
  const [liveEvents, setLiveEvents] = useState<RunEvent[]>([]);
  const [replayCursor, setReplayCursor] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState<"again" | "stop" | null>(null);
  const [justSettled, setJustSettled] = useState(false);
  const isMobile = useIsMobile();
  const outputRef = useRef<HTMLElement>(null);

  const isRunning = run?.status === "running";

  // The stream replays everything recorded so far, then follows the run live.
  useEffect(() => {
    if (!isRunning) return;
    const es = new EventSource(`${import.meta.env.BASE_URL}api/runs/${runId}/stream`, { withCredentials: true });
    es.onmessage = (e) => {
      let ev: RunEvent;
      try {
        ev = JSON.parse(e.data) as RunEvent;
      } catch {
        return;
      }
      setLiveEvents((prev) => [...prev, ev]);
      if (isTerminal(ev)) {
        es.close();
        setJustSettled(true);
        void queryClient.invalidateQueries({ queryKey: getGetRunQueryKey(runId) });
        void queryClient.invalidateQueries({ queryKey: getListRunsQueryKey() });
        void queryClient.invalidateQueries({ queryKey: getListWorkflowRunsQueryKey(workflowId) });
      }
    };
    es.onerror = () => {
      es.close();
      void queryClient.invalidateQueries({ queryKey: getGetRunQueryKey(runId) });
    };
    return () => es.close();
  }, [isRunning, runId, workflowId, queryClient]);

  // Bring the answer into view once the run settles, on screens where the
  // step list scrolls on its own.
  useEffect(() => {
    if (!justSettled || isMobile) return;
    const t = setTimeout(() => outputRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 150);
    return () => clearTimeout(t);
  }, [justSettled, isMobile, run?.status]);

  useEffect(() => {
    if (!isRunning) return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [isRunning]);

  const allEvents = useMemo(
    () => mergeEvents((run?.events ?? []) as RunEvent[], liveEvents),
    [run?.events, liveEvents],
  );

  // Replay walks the recorded events back onto the canvas at a quicker pace.
  const delays = useMemo(() => replayDelays(allEvents), [allEvents]);
  useEffect(() => {
    if (replayCursor == null) return;
    if (replayCursor >= allEvents.length) {
      const t = setTimeout(() => setReplayCursor(null), 900);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => setReplayCursor((c) => (c == null ? null : c + 1)), delays[replayCursor] ?? 20);
    return () => clearTimeout(t);
  }, [replayCursor, allEvents.length, delays]);

  const replaying = replayCursor != null;
  const shown = replaying ? allEvents.slice(0, replayCursor) : allEvents;

  const graphNodes = useMemo(() => (workflow?.graph?.nodes ?? []) as AgentForgeNode[], [workflow?.graph]);
  const graphEdges = useMemo(() => (workflow?.graph?.edges ?? []) as Edge[], [workflow?.graph]);
  const canvas = useMemo(() => buildCanvas(graphNodes, graphEdges, shown), [graphNodes, graphEdges, shown]);
  const labels = useMemo(
    () => new Map(graphNodes.map((n) => [n.id, String(n.data?.label ?? n.id)])),
    [graphNodes],
  );
  const log = useMemo(() => buildLog(shown, labels), [shown, labels]);
  const agentLookup = useMemo(() => agentLookupFrom(agents), [agents]);

  if (runLoading || workflowLoading) {
    return (
      <div className="p-4 md:p-8 space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-[360px] w-full" />
      </div>
    );
  }
  if (!run) return <div className="p-8">Run not found.</div>;

  const live = isRunning || replaying;
  const demo = isDemoRun(allEvents);
  const usage = usageFrom(shown);
  const totalTokens = usage
    ? usage.inputTokens + usage.outputTokens
    : replaying
      ? 0
      : (run.inputTokens ?? 0) + (run.outputTokens ?? 0);
  const cost = usage ? usage.costUsd : replaying ? 0 : Number(run.costUsd ?? 0);
  const steps = log.filter((i): i is StepItem => i.kind === "step");
  const doneSteps = steps.filter((s) => s.status === "finished").length;

  const startedAt = new Date(run.createdAt).getTime();
  const lastShown = shown.at(-1)?.createdAt;
  const elapsedMs = replaying
    ? lastShown != null && shown[0]?.createdAt != null
      ? new Date(lastShown).getTime() - new Date(shown[0].createdAt).getTime()
      : 0
    : isRunning
      ? now - startedAt
      : (runDurationMs(allEvents) ?? (run.finishedAt ? new Date(run.finishedAt).getTime() - startedAt : 0));
  const stepClock = replaying && lastShown != null ? new Date(lastShown).getTime() : now;

  const shownStatus = replaying
    ? shown.some((e) => e.type === "run.finished")
      ? "succeeded"
      : shown.some((e) => e.type === "run.failed")
        ? "failed"
        : "running"
    : run.status;
  const finished = shownStatus !== "running";
  const finalOutput = replaying
    ? (() => {
        const end = shown.find((e) => e.type === "run.finished");
        return end ? String(end.data?.output ?? "") : null;
      })()
    : (run.output ?? null);

  const runAgain = async () => {
    setBusy("again");
    try {
      const r = await api<{ id: string }>(`/runs/${runId}/fork`, { method: "POST" });
      setLocation(`/workflows/${workflowId}/runs/${r.id}`);
    } catch (err) {
      toast({ title: "Could not start the run", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const stop = async () => {
    setBusy("stop");
    try {
      await api(`/runs/${runId}/cancel`, { method: "POST" });
      await queryClient.invalidateQueries({ queryKey: getGetRunQueryKey(runId) });
    } catch (err) {
      toast({ title: "Could not stop the run", description: err instanceof Error ? err.message : String(err), variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  return (
    <AgentLookupContext.Provider value={agentLookup}>
      <div className="flex flex-col h-full min-h-0 bg-background">
        <div className="border-b bg-card shrink-0 px-3 md:px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLocation(`/workflows/${workflowId}`)}
            aria-label="Back to the workflow"
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div className="min-w-0 flex-1">
            <div className="text-xs text-muted-foreground truncate">{workflow?.name ?? "Workflow"}</div>
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="font-semibold truncate">Run {run.id.slice(0, 8)}</h1>
              <StatusPill status={shownStatus} />
              {replaying && (
                <span className="text-xs font-medium text-purple-600" data-testid="replay-indicator">
                  Replaying
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto justify-end" data-testid="run-actions">
            {isRunning ? (
              <Button variant="outline" size="sm" onClick={stop} disabled={busy === "stop"} className="gap-1.5" data-testid="stop-button">
                <Square className="h-3.5 w-3.5" />
                Stop
              </Button>
            ) : (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  onClick={() => setReplayCursor(replaying ? null : 0)}
                  data-testid="replay-button"
                  title="Play this run back on the canvas"
                >
                  <Play className="h-4 w-4" />
                  {replaying ? "Skip to end" : "Replay"}
                </Button>
                <Button
                  size="sm"
                  className="gap-1.5"
                  onClick={runAgain}
                  disabled={busy === "again"}
                  data-testid="fork-button"
                  title="Run the workflow again with the same input"
                >
                  <RotateCcw className="h-4 w-4" />
                  {busy === "again" ? "Starting..." : "Run again"}
                </Button>
              </>
            )}
            <CompareMenu runId={runId} workflowId={workflowId} />
            <ShareButton runId={runId} />
          </div>
        </div>

        {demo && (
          <div
            className="flex items-center gap-2 px-4 py-2 text-sm bg-amber-50 text-amber-800 border-b border-amber-200 shrink-0"
            data-testid="demo-run-label"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>
              <span className="font-semibold">Demo run, sample responses.</span>{" "}
              <span className="hidden sm:inline">
                No OpenAI key is set, so each agent answers with made-up text. The routing, timing and totals are real.
              </span>
            </span>
          </div>
        )}

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
          <div className="flex flex-col min-w-0 lg:flex-1 lg:min-h-0">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2 p-3 border-b bg-card/60 shrink-0" data-testid="run-stats">
              <Stat icon={Clock} label={finished ? "Took" : "Elapsed"}>
                {(Math.max(0, elapsedMs) / 1000).toFixed(1)} s
              </Stat>
              <Stat icon={Hash} label="Tokens">
                <AnimatedNumber value={totalTokens} format={(n) => Math.round(n).toLocaleString()} testId="run-token-count" />
              </Stat>
              <Stat icon={Coins} label="Est. cost">
                <AnimatedNumber value={cost} format={(n) => formatCost(n)} testId="run-cost" />
              </Stat>
              <Stat icon={ListChecks} label="Steps done">
                {doneSteps}
                <span className="text-muted-foreground text-sm font-normal"> / {steps.length}</span>
              </Stat>
            </div>
            <div className="h-[320px] shrink-0 lg:h-auto lg:flex-1 lg:min-h-0 bg-zinc-50 relative" data-testid="run-canvas">
              <ReactFlow
                nodes={canvas.nodes as Node[]}
                edges={canvas.edges}
                nodeTypes={nodeTypes}
                fitView
                fitViewOptions={{ padding: 0.12, maxZoom: 1.1 }}
                nodesDraggable={false}
                nodesConnectable={false}
                elementsSelectable={false}
                zoomOnScroll={false}
                preventScrolling={false}
                panOnDrag
                minZoom={0.2}
                proOptions={{ hideAttribution: true }}
              >
                <Background color="#d4d4d8" gap={18} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
          </div>

          <aside
            className="lg:w-[420px] xl:w-[480px] shrink-0 border-t lg:border-t-0 lg:border-l bg-background lg:overflow-y-auto"
            data-scroll-root
          >
            <div className="p-3 md:p-4 space-y-4">
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Input</h2>
                <div className="rounded-lg border bg-card p-3 text-sm whitespace-pre-wrap break-words max-h-40 overflow-auto">
                  {run.input}
                </div>
              </section>
              <section>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Steps</h2>
                <StepLog items={log} live={live && !finished} now={stepClock} follow={!isMobile} />
              </section>
              <section ref={outputRef}>
                <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground mb-2">Answer</h2>
                <div
                  data-testid="run-final-output"
                  key={finished ? "done" : "pending"}
                  className={`rounded-lg border p-3 text-sm whitespace-pre-wrap break-words ${
                    shownStatus === "failed"
                      ? "bg-red-50 border-red-200 text-red-700"
                      : finished && finalOutput
                        ? `bg-emerald-50/70 border-emerald-200 ${justSettled && !reducedMotion ? "af-settle" : ""}`
                        : "bg-card text-muted-foreground"
                  }`}
                >
                  {shownStatus === "failed"
                    ? run.error ?? "The run failed."
                    : shownStatus === "cancelled"
                      ? "Stopped before it finished."
                      : finalOutput || (finished ? "No output." : "The answer appears here when the last step finishes.")}
                </div>
                {finished && !replaying && run.finishedAt && (
                  <p className="mt-2 text-xs text-muted-foreground">
                    Finished {format(new Date(run.finishedAt), "MMM d, h:mm:ss a")}
                  </p>
                )}
              </section>
            </div>
          </aside>
        </div>
      </div>
    </AgentLookupContext.Provider>
  );
}

export default function WorkflowRun({ params }: { params: { id: string; runId: string } }) {
  return (
    <ReactFlowProvider>
      <RunView key={params.runId} workflowId={params.id} runId={params.runId} />
    </ReactFlowProvider>
  );
}
