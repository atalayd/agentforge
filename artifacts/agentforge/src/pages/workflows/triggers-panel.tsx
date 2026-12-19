import { useEffect, useState, useCallback } from "react";
import {
  Webhook,
  Clock,
  Copy,
  Check,
  Trash2,
  Plus,
  Power,
  PowerOff,
  ExternalLink,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { useToast } from "@/hooks/use-toast";
import { format } from "date-fns";

export interface TriggerDeliveryView {
  receivedAt: string;
  source: "webhook" | "cron";
  headers?: Record<string, string>;
  body?: string;
  runId?: string | null;
  status: "accepted" | "rejected";
  error?: string | null;
}

export interface WorkflowTrigger {
  id: string;
  workflowId: string;
  kind: "webhook" | "cron";
  name: string;
  enabled: boolean;
  secret: string;
  cronExpression: string | null;
  defaultInput: string;
  lastFiredAt: string | null;
  lastRunId: string | null;
  recentDeliveries?: TriggerDeliveryView[];
  createdAt: string;
}

const CRON_PRESETS: Array<{ label: string; expr: string }> = [
  { label: "Every minute (testing)", expr: "* * * * *" },
  { label: "Every 5 minutes", expr: "*/5 * * * *" },
  { label: "Every hour", expr: "0 * * * *" },
  { label: "Every day at 09:00 UTC", expr: "0 9 * * *" },
  { label: "Every Monday at 09:00 UTC", expr: "0 9 * * 1" },
];

async function api<T = unknown>(
  path: string,
  init: RequestInit = {},
): Promise<T> {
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

interface Props {
  workflowId: string;
}

export function TriggersPanel({ workflowId }: Props) {
  const { toast } = useToast();
  const [triggers, setTriggers] = useState<WorkflowTrigger[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState<"webhook" | "cron" | null>(null);
  const [form, setForm] = useState<{
    name: string;
    cronExpression: string;
    defaultInput: string;
  }>({ name: "", cronExpression: "0 * * * *", defaultInput: "" });
  const [copied, setCopied] = useState<string | null>(null);
  const [expandedDeliveries, setExpandedDeliveries] = useState<Record<string, boolean>>({});
  const [expandedDelivery, setExpandedDelivery] = useState<Record<string, boolean>>({});

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api<WorkflowTrigger[]>(
        `/workflows/${workflowId}/triggers`,
      );
      setTriggers(rows);
    } catch (err) {
      toast({
        title: "Failed to load triggers",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
  }, [workflowId, toast]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const onCreate = async (kind: "webhook" | "cron") => {
    try {
      const payload: Record<string, unknown> = {
        kind,
        name: form.name || (kind === "webhook" ? "Webhook" : "Schedule"),
      };
      if (kind === "cron") {
        payload.cronExpression = form.cronExpression;
        payload.defaultInput = form.defaultInput;
      }
      await api(`/workflows/${workflowId}/triggers`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      setCreating(null);
      setForm({ name: "", cronExpression: "0 * * * *", defaultInput: "" });
      await refresh();
      toast({ title: `${kind === "webhook" ? "Webhook" : "Schedule"} created` });
    } catch (err) {
      toast({
        title: "Failed to create trigger",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const toggleEnabled = async (t: WorkflowTrigger) => {
    try {
      await api(`/triggers/${t.id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !t.enabled }),
      });
      await refresh();
    } catch (err) {
      toast({
        title: "Failed to update trigger",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const onDelete = async (t: WorkflowTrigger) => {
    if (!confirm(`Delete this ${t.kind} trigger? This cannot be undone.`))
      return;
    try {
      await api(`/triggers/${t.id}`, { method: "DELETE" });
      await refresh();
      toast({ title: "Trigger deleted" });
    } catch (err) {
      toast({
        title: "Failed to delete trigger",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    }
  };

  const webhookUrl = (secret: string) =>
    `${window.location.origin}${import.meta.env.BASE_URL}api/hooks/${secret}`;

  const copyUrl = async (secret: string) => {
    const url = webhookUrl(secret);
    await navigator.clipboard.writeText(url);
    setCopied(secret);
    setTimeout(() => setCopied((c) => (c === secret ? null : c)), 1800);
  };

  return (
    <div
      className="flex-1 p-4 md:p-8 overflow-auto"
      data-testid="triggers-panel"
    >
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">Triggers</h2>
            <p className="text-sm text-muted-foreground mt-1">
              Run this workflow automatically on a schedule, or whenever an
              external system POSTs to a webhook URL.
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Button
              variant="outline"
              size="sm"
              data-testid="new-webhook-button"
              onClick={() => setCreating("webhook")}
            >
              <Plus className="h-4 w-4 mr-1" />
              <Webhook className="h-4 w-4 mr-1" />
              Webhook
            </Button>
            <Button
              variant="outline"
              size="sm"
              data-testid="new-cron-button"
              onClick={() => setCreating("cron")}
            >
              <Plus className="h-4 w-4 mr-1" />
              <Clock className="h-4 w-4 mr-1" />
              Schedule
            </Button>
          </div>
        </div>

        {creating && (
          <div
            className="p-5 border rounded-xl bg-card space-y-4"
            data-testid={`create-${creating}-form`}
          >
            <h3 className="font-semibold flex items-center gap-2">
              {creating === "webhook" ? (
                <Webhook className="h-4 w-4" />
              ) : (
                <Clock className="h-4 w-4" />
              )}
              New {creating === "webhook" ? "webhook" : "schedule"}
            </h3>
            <div className="grid gap-2">
              <Label>Name (optional)</Label>
              <Input
                placeholder={
                  creating === "webhook"
                    ? "e.g. GitHub PR opened"
                    : "e.g. Daily morning brief"
                }
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                data-testid="trigger-name-input"
              />
            </div>
            {creating === "cron" && (
              <>
                <div className="grid gap-2">
                  <Label>Schedule</Label>
                  <Select
                    value={form.cronExpression}
                    onValueChange={(v) =>
                      setForm({ ...form, cronExpression: v })
                    }
                  >
                    <SelectTrigger data-testid="cron-preset-select">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CRON_PRESETS.map((p) => (
                        <SelectItem key={p.expr} value={p.expr}>
                          {p.label}{" "}
                          <span className="text-muted-foreground font-mono text-xs ml-1">
                            ({p.expr})
                          </span>
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Input
                    placeholder="Or custom: minute hour day month weekday"
                    value={form.cronExpression}
                    onChange={(e) =>
                      setForm({ ...form, cronExpression: e.target.value })
                    }
                    className="font-mono text-sm"
                    data-testid="cron-expression-input"
                  />
                  <p className="text-xs text-muted-foreground">
                    All times are UTC.
                  </p>
                </div>
                <div className="grid gap-2">
                  <Label>Default input (sent to the workflow on every run)</Label>
                  <Textarea
                    rows={3}
                    placeholder="e.g. Summarize today's news in tech"
                    value={form.defaultInput}
                    onChange={(e) =>
                      setForm({ ...form, defaultInput: e.target.value })
                    }
                    data-testid="default-input-textarea"
                  />
                </div>
              </>
            )}
            <div className="flex gap-2 justify-end pt-2">
              <Button variant="ghost" onClick={() => setCreating(null)}>
                Cancel
              </Button>
              <Button
                onClick={() => onCreate(creating)}
                data-testid={`create-${creating}-submit`}
              >
                Create {creating}
              </Button>
            </div>
          </div>
        )}

        {loading && triggers === null ? (
          <div className="space-y-3">
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        ) : triggers && triggers.length === 0 ? (
          <div className="text-center py-16 border rounded-xl border-dashed">
            <Webhook className="h-10 w-10 mx-auto text-muted-foreground mb-3" />
            <p className="text-muted-foreground">
              No triggers yet. Workflows currently only run when you click Run.
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              Add a webhook to expose this workflow to external systems, or a
              schedule to run it on a cron.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {triggers?.map((t) => (
              <div
                key={t.id}
                className="p-4 border rounded-xl bg-card"
                data-testid={`trigger-${t.id}`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      {t.kind === "webhook" ? (
                        <Webhook className="h-4 w-4 text-blue-500" />
                      ) : (
                        <Clock className="h-4 w-4 text-purple-500" />
                      )}
                      <span className="font-semibold">
                        {t.name || (t.kind === "webhook" ? "Webhook" : "Schedule")}
                      </span>
                      <span
                        className={`text-xs px-2 py-0.5 rounded ${
                          t.enabled
                            ? "bg-emerald-500/15 text-emerald-500"
                            : "bg-zinc-500/15 text-zinc-400"
                        }`}
                      >
                        {t.enabled ? "Active" : "Disabled"}
                      </span>
                    </div>
                    {t.kind === "webhook" ? (
                      <div className="mt-2">
                        <Label className="text-xs text-muted-foreground">
                          Webhook URL. POST any JSON body to fire
                        </Label>
                        <div className="flex items-center gap-2 mt-1">
                          <code className="flex-1 text-xs bg-muted px-3 py-2 rounded font-mono truncate">
                            {webhookUrl(t.secret)}
                          </code>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => copyUrl(t.secret)}
                            data-testid={`copy-url-${t.id}`}
                          >
                            {copied === t.secret ? (
                              <Check className="h-4 w-4 text-emerald-500" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </Button>
                        </div>
                        <p className="text-xs text-muted-foreground mt-2">
                          Treat this URL like an API key. Anyone with it can
                          trigger your workflow.
                        </p>
                      </div>
                    ) : (
                      <div className="text-sm space-y-1 mt-2">
                        <div className="font-mono text-xs bg-muted px-2 py-1 rounded inline-block">
                          {t.cronExpression}
                        </div>
                        {t.defaultInput && (
                          <div className="text-xs text-muted-foreground line-clamp-2 mt-1">
                            Input: {t.defaultInput}
                          </div>
                        )}
                      </div>
                    )}
                    {t.lastFiredAt && (
                      <div className="text-xs text-muted-foreground mt-2 flex items-center gap-2">
                        Last fired:{" "}
                        {format(new Date(t.lastFiredAt), "MMM d, h:mm a")}
                        {t.lastRunId && (
                          <a
                            href={`${import.meta.env.BASE_URL}workflows/${workflowId}/runs/${t.lastRunId}`}
                            className="text-primary hover:underline inline-flex items-center gap-1"
                          >
                            View run <ExternalLink className="h-3 w-3" />
                          </a>
                        )}
                      </div>
                    )}
                    {t.recentDeliveries && t.recentDeliveries.length > 0 && (
                      <div className="mt-3 border-t pt-3" data-testid={`deliveries-${t.id}`}>
                        <button
                          className="flex items-center gap-1 text-xs font-medium hover:text-primary"
                          onClick={() =>
                            setExpandedDeliveries((s) => ({ ...s, [t.id]: !s[t.id] }))
                          }
                          data-testid={`toggle-deliveries-${t.id}`}
                        >
                          {expandedDeliveries[t.id] ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                          Recent deliveries ({t.recentDeliveries.length})
                        </button>
                        {expandedDeliveries[t.id] && (
                          <div className="mt-2 space-y-1.5">
                            {t.recentDeliveries.map((d, i) => {
                              const key = `${t.id}-${i}`;
                              const open = expandedDelivery[key];
                              return (
                                <div
                                  key={key}
                                  className="rounded border bg-muted/30 text-xs"
                                  data-testid={`delivery-${t.id}-${i}`}
                                >
                                  <button
                                    className="w-full flex items-center justify-between gap-2 px-2 py-1.5 text-left hover:bg-muted/60"
                                    onClick={() =>
                                      setExpandedDelivery((s) => ({ ...s, [key]: !s[key] }))
                                    }
                                  >
                                    <div className="flex items-center gap-2 min-w-0">
                                      {d.status === "accepted" ? (
                                        <CheckCircle2 className="h-3 w-3 text-emerald-500 shrink-0" />
                                      ) : (
                                        <XCircle className="h-3 w-3 text-red-500 shrink-0" />
                                      )}
                                      <span className="truncate">
                                        {format(new Date(d.receivedAt), "MMM d, HH:mm:ss")} · {d.status}
                                      </span>
                                    </div>
                                    {d.runId && (
                                      <a
                                        href={`${import.meta.env.BASE_URL}workflows/${workflowId}/runs/${d.runId}`}
                                        className="text-primary hover:underline inline-flex items-center gap-1 shrink-0"
                                        onClick={(e) => e.stopPropagation()}
                                      >
                                        run <ExternalLink className="h-3 w-3" />
                                      </a>
                                    )}
                                  </button>
                                  {open && (
                                    <div className="px-2 py-2 border-t space-y-2">
                                      {d.error && (
                                        <div className="text-red-500">Error: {d.error}</div>
                                      )}
                                      {d.headers && Object.keys(d.headers).length > 0 && (
                                        <div>
                                          <div className="text-muted-foreground mb-0.5">Headers</div>
                                          <pre className="bg-background border rounded p-1.5 font-mono text-[10px] whitespace-pre-wrap break-all">
{Object.entries(d.headers).map(([k, v]) => `${k}: ${v}`).join("\n")}
                                          </pre>
                                        </div>
                                      )}
                                      {d.body && (
                                        <div>
                                          <div className="text-muted-foreground mb-0.5">Body</div>
                                          <pre className="bg-background border rounded p-1.5 font-mono text-[10px] whitespace-pre-wrap break-all max-h-48 overflow-auto">
{d.body}
                                          </pre>
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col gap-1 shrink-0">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => toggleEnabled(t)}
                      data-testid={`toggle-${t.id}`}
                      title={t.enabled ? "Disable" : "Enable"}
                    >
                      {t.enabled ? (
                        <PowerOff className="h-4 w-4" />
                      ) : (
                        <Power className="h-4 w-4 text-emerald-500" />
                      )}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => onDelete(t)}
                      data-testid={`delete-${t.id}`}
                      title="Delete"
                    >
                      <Trash2 className="h-4 w-4 text-red-500" />
                    </Button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
