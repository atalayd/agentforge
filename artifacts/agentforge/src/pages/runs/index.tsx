import { useMemo, useState } from "react";
import { Link } from "wouter";
import { format } from "date-fns";
import { Activity, TerminalSquare, Coins, Download, X, StopCircle } from "lucide-react";
import {
  useListRuns,
  useListWorkflows,
  useCancelRun,
  getListRunsQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { formatCost, formatTokens } from "@/lib/cost";

const STATUSES = ["all", "running", "succeeded", "failed", "cancelled"] as const;
const TRIGGERS = ["all", "manual", "webhook", "cron", "api"] as const;

export default function RunsList() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const cancelRun = useCancelRun();
  const { data: workflows } = useListWorkflows();

  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [triggeredBy, setTriggeredBy] = useState<(typeof TRIGGERS)[number]>("all");
  const [workflowId, setWorkflowId] = useState<string>("all");
  const [since, setSince] = useState<string>("");
  const [until, setUntil] = useState<string>("");

  const params = useMemo(() => {
    const p: Record<string, string | number> = { limit: 100 };
    if (status !== "all") p.status = status;
    if (triggeredBy !== "all") p.triggeredBy = triggeredBy;
    if (workflowId !== "all") p.workflowId = workflowId;
    if (since) p.since = new Date(since).toISOString();
    if (until) p.until = new Date(until).toISOString();
    return p;
  }, [status, triggeredBy, workflowId, since, until]);

  const { data: runs, isLoading } = useListRuns(params);

  const handleCancel = (id: string) => {
    cancelRun.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Run cancelled" });
          queryClient.invalidateQueries({ queryKey: getListRunsQueryKey(params) });
        },
        onError: () => toast({ title: "Failed to cancel", variant: "destructive" }),
      },
    );
  };

  const handleExport = () => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (k !== "limit") qs.append(k, String(v));
    });
    const url = `${import.meta.env.BASE_URL}api/runs/export.csv${qs.toString() ? `?${qs}` : ""}`;
    window.open(url, "_blank");
  };

  const clearFilters = () => {
    setStatus("all");
    setTriggeredBy("all");
    setWorkflowId("all");
    setSince("");
    setUntil("");
  };

  const hasFilters = status !== "all" || triggeredBy !== "all" || workflowId !== "all" || since || until;

  return (
    <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="flex flex-col gap-6 max-w-5xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Runs</h1>
            <p className="text-muted-foreground mt-1">Every run of every workflow, newest first.</p>
          </div>
          <Button variant="outline" onClick={handleExport} className="gap-2" data-testid="export-csv">
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        </div>

        <Card className="p-4" data-testid="runs-filter-bar">
          <div className="grid gap-3 md:grid-cols-5">
            <div>
              <label className="text-xs text-muted-foreground">Status</label>
              <Select value={status} onValueChange={(v) => setStatus(v as typeof status)}>
                <SelectTrigger data-testid="filter-status"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {STATUSES.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Source</label>
              <Select value={triggeredBy} onValueChange={(v) => setTriggeredBy(v as typeof triggeredBy)}>
                <SelectTrigger data-testid="filter-source"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {TRIGGERS.map((s) => (
                    <SelectItem key={s} value={s}>{s}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Workflow</label>
              <Select value={workflowId} onValueChange={setWorkflowId}>
                <SelectTrigger data-testid="filter-workflow"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All workflows</SelectItem>
                  {workflows?.map((w) => (
                    <SelectItem key={w.id} value={w.id}>{w.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Since</label>
              <Input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} data-testid="filter-since" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Until</label>
              <Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} data-testid="filter-until" />
            </div>
          </div>
          {hasFilters && (
            <div className="mt-3">
              <Button variant="ghost" size="sm" onClick={clearFilters} className="gap-1 text-xs">
                <X className="h-3 w-3" /> Clear filters
              </Button>
            </div>
          )}
        </Card>

        <Card>
          <div className="divide-y divide-border">
            {isLoading ? (
              Array.from({ length: 5 }).map((_, i) => (
                <div key={i} className="p-4 flex items-center justify-between">
                  <div className="space-y-2">
                    <Skeleton className="h-5 w-64" />
                    <Skeleton className="h-4 w-32" />
                  </div>
                  <Skeleton className="h-6 w-20 rounded-full" />
                </div>
              ))
            ) : !runs || runs.length === 0 ? (
              <div className="p-16 text-center text-muted-foreground flex flex-col items-center justify-center">
                <Activity className="h-12 w-12 mb-4 opacity-20" />
                <p className="text-lg font-medium text-foreground">No executions match</p>
                <p className="mt-1">Adjust filters or run a workflow from the studio.</p>
              </div>
            ) : (
              runs.map((run) => (
                <div
                  key={run.id}
                  className="p-5 flex flex-col sm:flex-row sm:items-center justify-between hover:bg-muted/30 transition-colors gap-4"
                  data-testid={`run-row-${run.id}`}
                >
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-3 mb-1 flex-wrap">
                      <Link
                        href={`/workflows/${run.workflowId}/runs/${run.id}`}
                        className="text-base font-semibold hover:text-primary transition-colors truncate"
                      >
                        Run {run.id.slice(0, 8)}
                      </Link>
                      <Badge
                        variant={
                          run.status === "succeeded"
                            ? "default"
                            : run.status === "failed"
                              ? "destructive"
                              : "secondary"
                        }
                        className={run.status === "succeeded" ? "bg-emerald-500 hover:bg-emerald-600" : ""}
                      >
                        {run.status}
                      </Badge>
                      {run.triggeredBy && run.triggeredBy !== "manual" && (
                        <Badge variant="outline" className="text-[10px] uppercase">
                          {run.triggeredBy}
                        </Badge>
                      )}
                    </div>
                    <div className="text-sm text-muted-foreground flex items-center gap-2 flex-wrap">
                      <TerminalSquare className="h-3.5 w-3.5" />
                      {workflows?.find((w) => w.id === run.workflowId)?.name ?? `Workflow ${run.workflowId.slice(0, 8)}`} ·{" "}
                      {format(new Date(run.createdAt), "MMM d, yyyy h:mm a")}
                      {(run.costUsd != null || run.outputTokens != null) && (
                        <span className="inline-flex items-center gap-1 text-xs font-mono bg-muted px-2 py-0.5 rounded-full">
                          <Coins className="h-3 w-3" />
                          {formatCost(run.costUsd)} · {formatTokens((run.inputTokens ?? 0) + (run.outputTokens ?? 0))}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="shrink-0 flex gap-2">
                    {run.status === "running" && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="gap-1 text-amber-600"
                        onClick={() => handleCancel(run.id)}
                        disabled={cancelRun.isPending}
                        data-testid={`cancel-${run.id}`}
                      >
                        <StopCircle className="h-3.5 w-3.5" /> Cancel
                      </Button>
                    )}
                    <Link href={`/workflows/${run.workflowId}/runs/${run.id}`}>
                      <Button variant="outline" size="sm">View</Button>
                    </Link>
                  </div>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
