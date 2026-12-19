import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowLeft, ArrowRight, Equal } from "lucide-react";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Card } from "@/components/ui/card";
import { StatusPill, formatSeconds, triggerText } from "@/components/run/StatusPill";

type NodeStatus = "idle" | "running" | "finished" | "error";

interface NodeSummary {
  startedAt: string | null;
  finishedAt: string | null;
  durationMs: number | null;
  status: NodeStatus;
  input: unknown;
  output: unknown;
  error: string | null;
}

interface DiffNode {
  nodeId: string;
  label: string;
  type: string;
  changed: boolean;
  a: NodeSummary;
  b: NodeSummary;
}

interface RunHeader {
  id: string;
  status: string;
  input: string;
  output: string | null;
  error: string | null;
  createdAt: string;
  finishedAt: string | null;
  triggeredBy: string;
  forkedFromRunId?: string | null;
}

interface DiffResponse {
  workflow: { id: string; name: string };
  runA: RunHeader;
  runB: RunHeader;
  nodes: DiffNode[];
  demo?: boolean;
}

function fmtVal(v: unknown): string {
  if (v === null || v === undefined) return "—";
  if (typeof v === "string") return v;
  try {
    return JSON.stringify(v, null, 2);
  } catch {
    return String(v);
  }
}

function NodeCell({ s, otherText }: { s: NodeSummary; otherText: string }) {
  const ownText = s.error ?? fmtVal(s.output ?? s.input);
  const differs = ownText !== otherText;
  return (
    <div className="flex-1 min-w-0">
      <div className="flex items-center gap-2 mb-1.5">
        <StatusPill status={s.status} />
        {s.durationMs !== null && (
          <span className="text-xs text-muted-foreground">
            {formatSeconds(s.durationMs)}
          </span>
        )}
      </div>
      <pre
        className={`text-xs p-2 rounded border whitespace-pre-wrap break-words max-h-48 overflow-auto ${
          differs
            ? "bg-amber-500/5 border-amber-500/30"
            : "bg-muted border-transparent"
        }`}
      >
        {ownText || <span className="text-muted-foreground">(empty)</span>}
      </pre>
    </div>
  );
}

export default function WorkflowDiff({
  params,
}: {
  params: { id: string; a: string; b: string };
}) {
  const [, setLocation] = useLocation();
  const [data, setData] = useState<DiffResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showOnlyChanged, setShowOnlyChanged] = useState(true);

  const isSelfDiff = params.a === params.b;

  useEffect(() => {
    if (isSelfDiff) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${import.meta.env.BASE_URL}api/workflows/${params.id}/runs/${params.a}/diff/${params.b}`,
          { credentials: "include" },
        );
        if (!res.ok) {
          const body = await res.text();
          throw new Error(body || `HTTP ${res.status}`);
        }
        const json = (await res.json()) as DiffResponse;
        if (!cancelled) setData(json);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [params.id, params.a, params.b, isSelfDiff]);

  if (isSelfDiff) {
    return (
      <div className="flex flex-col items-center justify-center h-full p-8 text-center">
        <Equal className="h-12 w-12 text-muted-foreground mb-4" />
        <h1 className="text-2xl font-bold mb-2">Pick another run to compare</h1>
        <p className="text-muted-foreground mb-6 max-w-md">
          You're trying to diff a run against itself. Open the run and use the
          Compare dropdown to pick a peer.
        </p>
        <Button
          onClick={() =>
            setLocation(`/workflows/${params.id}/runs/${params.a}`)
          }
        >
          Back to run
        </Button>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="p-8">
        <Skeleton className="h-full w-full min-h-[600px]" />
      </div>
    );
  }
  if (error || !data) {
    return (
      <div className="p-8 text-center">
        <h1 className="text-2xl font-bold mb-2">Diff unavailable</h1>
        <p className="text-muted-foreground mb-4">{error}</p>
        <Button
          onClick={() => setLocation(`/workflows/${params.id}`)}
          variant="outline"
        >
          Back to workflow
        </Button>
      </div>
    );
  }

  const changedCount = data.nodes.filter((n) => n.changed).length;
  const visible = showOnlyChanged
    ? data.nodes.filter((n) => n.changed)
    : data.nodes;

  return (
    <div className="flex flex-col h-full overflow-hidden bg-background">
      <div className="h-14 border-b flex items-center justify-between px-4 shrink-0 bg-card">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setLocation(`/workflows/${params.id}`)}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="font-bold text-lg">Diff</h1>
          <span className="text-sm text-muted-foreground">
            {data.workflow.name}
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span
            className="text-sm text-muted-foreground"
            data-testid="diff-summary"
          >
            {changedCount} of {data.nodes.length} node
            {data.nodes.length === 1 ? "" : "s"} changed
          </span>
          <Button
            variant={showOnlyChanged ? "default" : "outline"}
            size="sm"
            onClick={() => setShowOnlyChanged((v) => !v)}
            data-testid="toggle-changed-only"
          >
            {showOnlyChanged ? "Show all" : "Changed only"}
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-auto p-4 md:p-6">
        <div className="max-w-7xl mx-auto space-y-4">
          {/* Run headers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {[
              { label: "A", run: data.runA },
              { label: "B", run: data.runB },
            ].map(({ label, run }) => (
              <Card key={label} className="p-4">
                <div className="flex items-center justify-between mb-2">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{label}</Badge>
                    <code className="text-xs text-muted-foreground">
                      {run.id.slice(0, 8)}
                    </code>
                    <StatusPill status={run.status} />
                  </div>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      setLocation(`/workflows/${params.id}/runs/${run.id}`)
                    }
                  >
                    Open <ArrowRight className="ml-1 h-3 w-3" />
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {format(new Date(run.createdAt), "MMM d, yyyy h:mm:ss a")} ·{" "}
                  {triggerText(run.triggeredBy, Boolean(run.forkedFromRunId))}
                </p>
              </Card>
            ))}
          </div>

          {/* Per-node diff */}
          {visible.length === 0 ? (
            <Card className="p-12 text-center">
              <Equal className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
              <h2 className="font-semibold">Identical</h2>
              <p className="text-sm text-muted-foreground mt-1">
                Every step gave the same output. Press "Show all" to look
                anyway.
              </p>
              {data.demo && (
                <p className="text-sm text-muted-foreground mt-3 max-w-md mx-auto">
                  The demo model gives the same answer to the same input. Run
                  it again with a different input to see a real difference.
                </p>
              )}
            </Card>
          ) : (
            <div className="space-y-3" data-testid="diff-node-list">
              {visible.map((n) => (
                <Card
                  key={n.nodeId}
                  className={`p-4 ${n.changed ? "border-amber-500/40" : ""}`}
                  data-testid={`diff-node-${n.nodeId}`}
                  data-changed={n.changed}
                >
                  <div className="flex items-center justify-between mb-3">
                    <div className="flex items-center gap-2">
                      <h3 className="font-semibold">{n.label}</h3>
                      <Badge variant="outline" className="text-xs">
                        {n.type}
                      </Badge>
                      <code className="text-xs text-muted-foreground">
                        {n.nodeId}
                      </code>
                    </div>
                    {n.changed && (
                      <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30">
                        changed
                      </Badge>
                    )}
                  </div>
                  <div className="flex gap-3">
                    <NodeCell
                      s={n.a}
                      otherText={n.b.error ?? fmtVal(n.b.output ?? n.b.input)}
                    />
                    <NodeCell
                      s={n.b}
                      otherText={n.a.error ?? fmtVal(n.a.output ?? n.a.input)}
                    />
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
