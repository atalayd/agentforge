import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { ArrowRight, Sparkles, Zap, Trash2, User } from "lucide-react";
import {
  useListUserTemplates,
  useDeleteUserTemplate,
  useInstantiateUserTemplate,
  getListUserTemplatesQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";

interface BuiltInTemplate {
  slug: string;
  name: string;
  category: string;
  tagline: string;
  description: string;
  nodeCount: number;
  agentCount: number;
}

interface Workflow {
  id: string;
  name: string;
}

function countLabel(n: number, noun: string): string {
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
}

async function api<T = unknown>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${import.meta.env.BASE_URL}api${path}`, {
    credentials: "include",
    headers: { "Content-Type": "application/json", ...(init.headers ?? {}) },
    ...init,
  });
  const text = await res.text();
  const body = text ? JSON.parse(text) : undefined;
  if (!res.ok) {
    throw new Error(
      (body && typeof body === "object" && "error" in body
        ? String((body as { error: unknown }).error)
        : null) ?? `HTTP ${res.status}`,
    );
  }
  return body as T;
}

export default function TemplatesPage() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [templates, setTemplates] = useState<BuiltInTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [instantiating, setInstantiating] = useState<string | null>(null);

  const { data: userTemplates } = useListUserTemplates();
  const deleteUserTpl = useDeleteUserTemplate();
  const instantiateUserTpl = useInstantiateUserTemplate();

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await api<BuiltInTemplate[]>("/templates");
        if (!cancelled) setTemplates(list);
      } catch (err) {
        if (!cancelled) {
          toast({
            title: "Couldn't load templates",
            description: err instanceof Error ? err.message : String(err),
            variant: "destructive",
          });
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [toast]);

  const onUseBuiltIn = async (slug: string) => {
    setInstantiating(slug);
    try {
      const wf = await api<Workflow>(`/templates/${slug}/instantiate`, {
        method: "POST",
        body: "{}",
      });
      toast({ title: `Created "${wf.name}"`, description: "Opening the studio…" });
      setLocation(`/workflows/${wf.id}`);
    } catch (err) {
      toast({
        title: "Couldn't create workflow",
        description: err instanceof Error ? err.message : String(err),
        variant: "destructive",
      });
    } finally {
      setInstantiating(null);
    }
  };

  const onUseUserTpl = (id: string) => {
    instantiateUserTpl.mutate(
      { id },
      {
        onSuccess: (wf: Workflow) => {
          toast({ title: `Created "${wf.name}"`, description: "Opening the studio…" });
          setLocation(`/workflows/${wf.id}`);
        },
        onError: (err: unknown) => {
          toast({
            title: "Couldn't create workflow",
            description: err instanceof Error ? err.message : String(err),
            variant: "destructive",
          });
        },
      },
    );
  };

  const onDeleteUserTpl = (id: string, name: string) => {
    if (!confirm(`Delete "${name}" from your templates?`)) return;
    deleteUserTpl.mutate(
      { id },
      {
        onSuccess: () => {
          toast({ title: "Template removed" });
          queryClient.invalidateQueries({ queryKey: getListUserTemplatesQueryKey() });
        },
        onError: () => toast({ title: "Failed to delete", variant: "destructive" }),
      },
    );
  };

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex-1 overflow-auto p-4 md:p-8">
        <div className="max-w-6xl mx-auto space-y-10">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Templates</h1>
            <p className="text-muted-foreground mt-1">
              Starter workflows. Using one copies it and its agents into your account to edit and run.
            </p>
          </div>
          {userTemplates && userTemplates.length > 0 && (
            <section data-testid="my-templates-section">
              <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
                <User className="h-4 w-4 text-primary" /> My Templates
                <Badge variant="secondary" className="text-[10px]">{userTemplates.length}</Badge>
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {userTemplates.map((t) => (
                  <Card key={t.id} className="p-5 flex flex-col" data-testid={`user-template-${t.id}`}>
                    <div className="flex items-start justify-between mb-3">
                      <Badge variant="secondary">custom</Badge>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span><Zap className="h-3 w-3 inline mr-0.5" aria-hidden />{countLabel(t.nodeCount, "node")}</span>
                        <span><Sparkles className="h-3 w-3 inline mr-0.5" aria-hidden />{countLabel(t.agents?.length ?? 0, "agent")}</span>
                      </div>
                    </div>
                    <h3 className="font-semibold text-base mb-1">{t.name}</h3>
                    <p className="text-xs text-muted-foreground flex-1 mb-4 line-clamp-3">
                      {t.description ?? ""}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        onClick={() => onUseUserTpl(t.id)}
                        disabled={instantiateUserTpl.isPending}
                        className="flex-1"
                        data-testid={`use-user-template-${t.id}`}
                      >
                        Use template <ArrowRight className="h-4 w-4 ml-1" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onDeleteUserTpl(t.id, t.name)}
                        disabled={deleteUserTpl.isPending}
                        title="Delete"
                        data-testid={`delete-user-template-${t.id}`}
                      >
                        <Trash2 className="h-4 w-4 text-destructive" />
                      </Button>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          <section>
            <h2 className="text-base font-semibold mb-3 flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" /> Starter templates
            </h2>
            {loading ? (
              <p className="text-sm text-muted-foreground">Loading templates…</p>
            ) : (
              <div
                className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
                data-testid="templates-grid"
              >
                {templates.map((t) => (
                  <Card key={t.slug} className="p-5 flex flex-col" data-testid={`template-${t.slug}`}>
                    <div className="flex items-start justify-between mb-3">
                      <Badge variant="secondary">{t.category}</Badge>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        <span><Zap className="h-3 w-3 inline mr-0.5" aria-hidden />{countLabel(t.nodeCount, "node")}</span>
                        <span><Sparkles className="h-3 w-3 inline mr-0.5" aria-hidden />{countLabel(t.agentCount, "agent")}</span>
                      </div>
                    </div>
                    <h3 className="font-semibold text-base mb-1">{t.name}</h3>
                    <p className="text-sm text-muted-foreground mb-3">{t.tagline}</p>
                    <p className="text-xs text-muted-foreground flex-1 mb-4 line-clamp-3">{t.description}</p>
                    <Button
                      onClick={() => onUseBuiltIn(t.slug)}
                      disabled={instantiating === t.slug}
                      className="w-full"
                      data-testid={`use-template-${t.slug}`}
                    >
                      {instantiating === t.slug ? "Creating…" : "Use template"}
                      <ArrowRight className="h-4 w-4 ml-1" />
                    </Button>
                  </Card>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
