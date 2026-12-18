import { Link } from "wouter";
import { format } from "date-fns";
import { Activity, GitMerge, Users, TerminalSquare, TrendingUp, DollarSign, CheckCircle2 } from "lucide-react";
import { useGetMyStats, useGetMyTrends } from "@workspace/api-client-react";
import {
  Area,
  AreaChart,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { formatCost } from "@/lib/cost";

interface SparkProps {
  data: Array<{ date: string; value: number }>;
  color: string;
  format?: (n: number) => string;
  variant?: "area" | "line";
}

function Sparkline({ data, color, format: fmt, variant = "area" }: SparkProps) {
  const Inner = variant === "area" ? AreaChart : LineChart;
  return (
    <ResponsiveContainer width="100%" height={64}>
      <Inner data={data} margin={{ top: 4, right: 4, bottom: 0, left: 4 }}>
        <defs>
          <linearGradient id={`g-${color}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity={0.45} />
            <stop offset="100%" stopColor={color} stopOpacity={0} />
          </linearGradient>
        </defs>
        <XAxis dataKey="date" hide />
        <YAxis hide domain={["auto", "auto"]} />
        <Tooltip
          contentStyle={{
            background: "hsl(var(--background))",
            border: "1px solid hsl(var(--border))",
            borderRadius: 6,
            fontSize: 11,
          }}
          labelFormatter={(l) => format(new Date(l as string), "MMM d")}
          formatter={(v) => [fmt ? fmt(v as number) : String(v), ""]}
        />
        {variant === "area" ? (
          <Area
            type="monotone"
            dataKey="value"
            stroke={color}
            fill={`url(#g-${color})`}
            strokeWidth={2}
            isAnimationActive={false}
          />
        ) : (
          <Line
            type="monotone"
            dataKey="value"
            stroke={color}
            strokeWidth={2}
            dot={false}
            isAnimationActive={false}
          />
        )}
      </Inner>
    </ResponsiveContainer>
  );
}

export default function Dashboard() {
  const { data: stats, isLoading } = useGetMyStats();
  const { data: trends } = useGetMyTrends({ days: 14 });

  const series = trends?.series ?? [];
  const runsSeries = series.map((b) => ({ date: b.day, value: b.runs }));
  const costSeries = series.map((b) => ({ date: b.day, value: b.cost ?? 0 }));
  const successSeries = series.map((b) => ({ date: b.day, value: b.successRate }));
  const totalRuns14d = runsSeries.reduce((a, b) => a + b.value, 0);
  const totalCost14d = costSeries.reduce((a, b) => a + b.value, 0);
  const overallSuccess = (() => {
    const totals = series.reduce(
      (acc, b) => ({ r: acc.r + b.runs, s: acc.s + (b.succeeded ?? 0) }),
      { r: 0, s: 0 },
    );
    return totals.r > 0 ? Math.round((totals.s / totals.r) * 100) : 0;
  })();

  return (
    <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="flex flex-col gap-8 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Dashboard</h1>
            <p className="text-muted-foreground mt-1">Your workflows, agents and recent runs.</p>
          </div>
          <div className="flex items-center gap-3">
            <Link href="/agents/new">
              <Button variant="outline" className="gap-2">
                <Users className="h-4 w-4" /> New Agent
              </Button>
            </Link>
            <Link href="/workflows">
              <Button className="gap-2">
                <GitMerge className="h-4 w-4" /> New Workflow
              </Button>
            </Link>
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-6 md:grid-cols-3">
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
            <Skeleton className="h-32 rounded-xl" />
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Workflows</CardTitle>
                <GitMerge className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{stats?.workflowCount || 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Agents</CardTitle>
                <Users className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{stats?.agentCount || 0}</div>
              </CardContent>
            </Card>
            <Card>
              <CardHeader className="flex flex-row items-center justify-between pb-2">
                <CardTitle className="text-sm font-medium text-muted-foreground">Runs</CardTitle>
                <Activity className="h-4 w-4 text-primary" />
              </CardHeader>
              <CardContent>
                <div className="text-3xl font-bold">{stats?.runCount || 0}</div>
              </CardContent>
            </Card>
          </div>
        )}

        <div className="grid gap-6 md:grid-cols-3" data-testid="trend-cards">
          <Card data-testid="trend-runs">
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <TrendingUp className="h-4 w-4 text-primary" /> Runs (14d)
                </CardTitle>
                <span className="text-lg font-bold">{totalRuns14d}</span>
              </div>
              <CardDescription className="text-xs">Daily execution count</CardDescription>
            </CardHeader>
            <CardContent className="pb-3">
              <Sparkline data={runsSeries} color="#3b82f6" />
            </CardContent>
          </Card>
          <Card data-testid="trend-cost">
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <DollarSign className="h-4 w-4 text-primary" /> Spend (14d)
                </CardTitle>
                <span className="text-lg font-bold font-mono">{formatCost(totalCost14d)}</span>
              </div>
              <CardDescription className="text-xs">Daily est. cost</CardDescription>
            </CardHeader>
            <CardContent className="pb-3">
              <Sparkline data={costSeries} color="#10b981" format={(n) => formatCost(n)} />
            </CardContent>
          </Card>
          <Card data-testid="trend-success">
            <CardHeader className="pb-1">
              <div className="flex items-center justify-between">
                <CardTitle className="text-sm font-medium text-muted-foreground flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-primary" /> Success rate
                </CardTitle>
                <span className="text-lg font-bold">{overallSuccess}%</span>
              </div>
              <CardDescription className="text-xs">% succeeded per day</CardDescription>
            </CardHeader>
            <CardContent className="pb-3">
              <Sparkline data={successSeries} color="#a855f7" variant="line" format={(n) => `${n}%`} />
            </CardContent>
          </Card>
        </div>

        <div>
          <h2 className="text-xl font-bold tracking-tight mb-4">Recent runs</h2>
          <Card>
            <div className="divide-y divide-border">
              {isLoading ? (
                Array.from({ length: 3 }).map((_, i) => (
                  <div key={i} className="p-4 flex items-center justify-between">
                    <div className="space-y-2">
                      <Skeleton className="h-4 w-48" />
                      <Skeleton className="h-3 w-32" />
                    </div>
                    <Skeleton className="h-8 w-24 rounded-full" />
                  </div>
                ))
              ) : stats?.recentRuns?.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground flex flex-col items-center justify-center">
                  <TerminalSquare className="h-8 w-8 mb-3 opacity-20" />
                  <p>No executions yet.</p>
                  <p className="text-sm">Run a workflow to see it here.</p>
                </div>
              ) : (
                stats?.recentRuns?.map((run) => (
                  <div key={run.id} className="p-4 flex items-center justify-between hover:bg-muted/50 transition-colors">
                    <div>
                      <div className="font-medium text-sm">
                        <Link href={`/workflows/${run.workflowId}/runs/${run.id}`} className="hover:underline">
                          Run {run.id.slice(0, 8)}
                        </Link>
                      </div>
                      <div className="text-xs text-muted-foreground mt-1">
                        {format(new Date(run.createdAt), "MMM d, yyyy h:mm a")}
                      </div>
                    </div>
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
                  </div>
                ))
              )}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
