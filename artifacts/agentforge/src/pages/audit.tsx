import { useMemo, useState } from "react";
import { useGetMyAudit } from "@workspace/api-client-react";
import { format } from "date-fns";
import { ScrollText, Plus, Pencil, Trash2, Play, Copy, Sparkles, Key, ShieldCheck, X } from "lucide-react";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

function iconForAction(action: string) {
  if (action.endsWith(".create") || action.endsWith(".import")) return Plus;
  if (action.endsWith(".update")) return Pencil;
  if (action.endsWith(".delete")) return Trash2;
  if (action.endsWith(".duplicate")) return Copy;
  if (action.endsWith(".instantiate")) return Sparkles;
  if (action === "run.start") return Play;
  if (action.startsWith("credential.")) return Key;
  return ShieldCheck;
}

function actionTone(action: string): "default" | "secondary" | "destructive" {
  if (action.endsWith(".delete")) return "destructive";
  if (action.endsWith(".update")) return "secondary";
  return "default";
}

function describe(action: string, resourceType: string, after: unknown, before: unknown): string {
  const snap = (after as Record<string, unknown> | null) ?? (before as Record<string, unknown> | null);
  const label = snap && typeof snap.name === "string" ? snap.name : resourceType;
  const verb = action.split(".").slice(1).join(".") || action;
  return `${verb} • ${label}`;
}

const RESOURCE_TYPES = ["all", "workflow", "agent", "run", "credential", "trigger", "template"];

export default function AuditPage() {
  const [action, setAction] = useState("");
  const [resourceType, setResourceType] = useState<string>("all");
  const [since, setSince] = useState("");
  const [until, setUntil] = useState("");
  const filtered = action !== "" || resourceType !== "all" || since !== "" || until !== "";

  const params = useMemo(() => {
    const p: Record<string, string | number> = { limit: 200 };
    if (action.trim()) p.action = action.trim();
    if (resourceType !== "all") p.resourceType = resourceType;
    if (since) p.since = new Date(since).toISOString();
    if (until) p.until = new Date(until).toISOString();
    return p;
  }, [action, resourceType, since, until]);

  const { data: rows, isLoading } = useGetMyAudit(params);
  const hasFilters = !!(action || resourceType !== "all" || since || until);

  return (
    <div className="flex-1 overflow-y-auto">
      <div className="max-w-5xl mx-auto p-4 md:p-8 space-y-6">
        <header>
          <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Activity log</h1>
          <p className="text-muted-foreground mt-1">
            Changes you make to workflows, agents and credentials, and every run you start. Entries are never edited or removed.
          </p>
        </header>

        <Card className="p-4" data-testid="audit-filters">
          <div className="grid gap-3 md:grid-cols-4">
            <div>
              <label className="text-xs text-muted-foreground">Action contains</label>
              <Input
                value={action}
                onChange={(e) => setAction(e.target.value)}
                placeholder="e.g. workflow.update"
                data-testid="filter-action"
              />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Resource</label>
              <Select value={resourceType} onValueChange={setResourceType}>
                <SelectTrigger data-testid="filter-resource"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {RESOURCE_TYPES.map((r) => (
                    <SelectItem key={r} value={r}>{r}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Since</label>
              <Input type="datetime-local" value={since} onChange={(e) => setSince(e.target.value)} data-testid="audit-since" />
            </div>
            <div>
              <label className="text-xs text-muted-foreground">Until</label>
              <Input type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} data-testid="audit-until" />
            </div>
          </div>
          {hasFilters && (
            <Button
              variant="ghost"
              size="sm"
              className="mt-3 gap-1 text-xs"
              onClick={() => { setAction(""); setResourceType("all"); setSince(""); setUntil(""); }}
            >
              <X className="h-3 w-3" /> Clear
            </Button>
          )}
        </Card>

        {isLoading ? (
          <div className="space-y-3">
            {[0, 1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-16 w-full" />
            ))}
          </div>
        ) : !rows || rows.length === 0 ? (
          <Card className="p-12 text-center">
            <ScrollText className="h-10 w-10 mx-auto text-muted-foreground/50 mb-3" />
            {filtered ? (
              <>
                <h2 className="font-medium">No activity matches</h2>
                <p className="text-sm text-muted-foreground mt-1">Try widening the filters.</p>
              </>
            ) : (
              <>
                <h2 className="font-medium">No activity yet</h2>
                <p className="text-sm text-muted-foreground mt-1">
                  Edit a workflow or start a run and it shows up here.
                </p>
              </>
            )}
          </Card>
        ) : (
          <Card className="divide-y divide-border" data-testid="audit-list">
            {rows.map((entry) => {
              const Icon = iconForAction(entry.action);
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-4 p-4 hover:bg-muted/30 transition-colors"
                  data-testid={`audit-entry-${entry.id}`}
                >
                  <div className="h-8 w-8 rounded-md bg-muted flex items-center justify-center flex-shrink-0 mt-0.5">
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <Badge variant={actionTone(entry.action)} className="font-mono text-[10px]">
                        {entry.action}
                      </Badge>
                      <span className="text-sm font-medium truncate">
                        {describe(entry.action, entry.resourceType, entry.after, entry.before)}
                      </span>
                    </div>
                    {entry.resourceId && (
                      <div className="text-xs text-muted-foreground font-mono mt-1 truncate">
                        {entry.resourceType} · {entry.resourceId}
                      </div>
                    )}
                  </div>
                  <time
                    className="text-xs text-muted-foreground whitespace-nowrap pt-1"
                    dateTime={entry.createdAt}
                    title={format(new Date(entry.createdAt), "PPpp")}
                  >
                    {format(new Date(entry.createdAt), "MMM d, h:mm a")}
                  </time>
                </div>
              );
            })}
          </Card>
        )}
      </div>
    </div>
  );
}
