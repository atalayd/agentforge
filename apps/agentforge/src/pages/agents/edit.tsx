import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { ArrowLeft, Save, Trash2, Code2, PenLine, MessageSquare, Send, Loader2, Sparkles } from "lucide-react";
import { useGetAgent, useUpdateAgent, useDeleteAgent } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/skeleton";
import { AVAILABLE_TOOLS } from "@/lib/tools";
import { CodeEditor } from "@/components/CodeEditor";
import { MissingPanel } from "@/pages/not-found";
import { useServerStatus } from "@/lib/server-status";

type AgentDraft = z.infer<typeof agentSchema>;

const agentSchema = z.object({
  name: z.string().min(1, "Name is required"),
  description: z.string().optional(),
  role: z.string().optional(),
  systemPrompt: z.string().optional(),
  model: z.string().min(1, "Model is required"),
  temperature: z.coerce.number().min(0).max(2).optional(),
  tools: z.array(z.string()).default([]),
  knowledge: z.string().optional(),
});

export default function AgentStudio({ params }: { params: { id: string } }) {
  const { id } = params;
  const [, setLocation] = useLocation();
  const { data: agent, isLoading } = useGetAgent(id);
  const updateAgent = useUpdateAgent();
  const deleteAgent = useDeleteAgent();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState("edit");

  const form = useForm<z.infer<typeof agentSchema>>({
    resolver: zodResolver(agentSchema),
    defaultValues: {
      name: "",
      description: "",
      role: "",
      systemPrompt: "",
      model: "gpt-5-mini",
      temperature: 1,
      tools: [],
      knowledge: "",
    },
  });

  const initializedForId = useRef<string | null>(null);

  useEffect(() => {
    if (agent && initializedForId.current !== id) {
      initializedForId.current = id;
      form.reset({
        name: agent.name,
        description: agent.description || "",
        role: agent.role || "",
        systemPrompt: agent.systemPrompt || "",
        model: agent.model || "gpt-5-mini",
        temperature: agent.temperature ?? 1,
        tools: agent.tools ?? [],
        knowledge: agent.knowledge ?? "",
      });
    }
  }, [agent, id, form]);

  function onSubmit(values: z.infer<typeof agentSchema>) {
    updateAgent.mutate(
      { id, data: values },
      {
        onSuccess: (updatedAgent) => {
          queryClient.setQueryData(["/api/agents", id], updatedAgent);
          toast({ title: "Agent saved successfully" });
        },
        onError: () => {
          toast({ title: "Failed to save agent", variant: "destructive" });
        },
      }
    );
  }

  function applyCodeAgent(next: AgentDraft) {
    form.reset(next);
    updateAgent.mutate(
      { id, data: next },
      {
        onSuccess: (updatedAgent) => {
          queryClient.setQueryData(["/api/agents", id], updatedAgent);
          toast({ title: "Agent updated from code" });
          setActiveTab("edit");
        },
        onError: () => {
          toast({ title: "Failed to apply agent code", variant: "destructive" });
        },
      },
    );
  }

  function validateCodeAgent(next: unknown): string | null {
    const result = agentSchema.safeParse(next);
    if (!result.success) {
      const firstIssue = result.error.issues[0];
      return firstIssue
        ? `${firstIssue.path.join(".") || "value"}: ${firstIssue.message}`
        : "Invalid agent shape.";
    }
    return null;
  }

  function handleDelete() {
    deleteAgent.mutate(
      { id },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: ["/api/agents"] });
          toast({ title: "Agent deleted" });
          setLocation("/agents");
        },
        onError: () => {
          toast({ title: "Failed to delete agent", variant: "destructive" });
        },
      }
    );
  }

  if (isLoading) {
    return <div className="p-8"><Skeleton className="h-96 w-full" /></div>;
  }

  if (!agent) {
    return <MissingPanel title="Agent not found" href="/agents" cta="Back to agents" />;
  }

  return (
    <div className="flex-1 overflow-hidden flex flex-col bg-muted/10">
      <div className="h-16 px-6 border-b bg-background flex items-center justify-between shrink-0">
        <div className="flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/agents")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <h1 className="text-xl font-bold truncate max-w-sm">{agent.name}</h1>
        </div>
        <div className="flex items-center gap-2">
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="ghost" size="icon" className="text-destructive hover:text-destructive hover:bg-destructive/10">
                <Trash2 className="h-4 w-4" />
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>Delete Agent?</AlertDialogTitle>
                <AlertDialogDescription>
                  This cannot be undone. Any workflows using this agent may break.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction onClick={handleDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                  Delete
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
          <Button onClick={form.handleSubmit(onSubmit)} disabled={updateAgent.isPending} className="gap-2">
            <Save className="h-4 w-4" />
            {updateAgent.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-hidden flex">
        <div className="w-full max-w-4xl mx-auto p-6 overflow-auto">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
            <div className="flex justify-between items-center mb-6">
              <TabsList>
                <TabsTrigger value="edit" className="gap-2"><PenLine className="h-4 w-4"/> Editor</TabsTrigger>
                <TabsTrigger value="json" className="gap-2"><Code2 className="h-4 w-4"/> JSON</TabsTrigger>
                <TabsTrigger value="playground" className="gap-2" data-testid="tab-playground"><MessageSquare className="h-4 w-4"/> Playground</TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="edit" className="mt-0 outline-none">
              <Form {...form}>
                <form className="space-y-6 bg-card border rounded-xl p-6 shadow-sm">
                  <div className="grid md:grid-cols-2 gap-6">
                    <FormField
                      control={form.control}
                      name="name"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Agent Name</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="role"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Role</FormLabel>
                          <FormControl>
                            <Input {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="description"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Description</FormLabel>
                        <FormControl>
                          <Textarea className="resize-none" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <div className="grid md:grid-cols-2 gap-6">
                    <FormField
                      control={form.control}
                      name="model"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Model</FormLabel>
                          {/* Radix's hidden native select reports "" when form.reset swaps the
                              value after mount; taking it would blank the model. */}
                          <Select onValueChange={(v) => v && field.onChange(v)} value={field.value}>
                            <FormControl>
                              <SelectTrigger>
                                <SelectValue />
                              </SelectTrigger>
                            </FormControl>
                            <SelectContent>
                              <SelectItem value="gpt-5-mini">gpt-5-mini</SelectItem>
                              <SelectItem value="gpt-5">gpt-5</SelectItem>
                              <SelectItem value="gpt-4o-mini">gpt-4o-mini</SelectItem>
                            </SelectContent>
                          </Select>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    <FormField
                      control={form.control}
                      name="temperature"
                      render={({ field }) => (
                        <FormItem>
                          <FormLabel>Temperature ({field.value})</FormLabel>
                          <FormControl>
                            <Input type="number" step="0.1" min="0" max="2" {...field} />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                  </div>

                  <FormField
                    control={form.control}
                    name="systemPrompt"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>System Prompt</FormLabel>
                        <FormControl>
                          <Textarea className="min-h-[200px] font-mono text-sm" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="tools"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Tools</FormLabel>
                        <FormDescription>
                          Capabilities this agent can call. Used by Orchestrator nodes when routing to children.
                        </FormDescription>
                        <div className="grid md:grid-cols-2 gap-2 pt-1">
                          {AVAILABLE_TOOLS.map((tool) => {
                            const checked = field.value?.includes(tool.id) ?? false;
                            return (
                              <label
                                key={tool.id}
                                data-testid={`agent-tool-${tool.id}`}
                                className="flex items-start gap-3 rounded-md border p-3 cursor-pointer hover:bg-muted/50"
                              >
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={(c) => {
                                    const next = new Set(field.value ?? []);
                                    if (c) next.add(tool.id);
                                    else next.delete(tool.id);
                                    field.onChange(Array.from(next));
                                  }}
                                />
                                <div className="space-y-0.5">
                                  <div className="text-sm font-medium leading-none">{tool.label}</div>
                                  <div className="text-xs text-muted-foreground">{tool.description}</div>
                                </div>
                              </label>
                            );
                          })}
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />

                  <FormField
                    control={form.control}
                    name="knowledge"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel>Knowledge</FormLabel>
                        <FormDescription>
                          Reference notes, facts, or context appended to the system prompt at runtime.
                        </FormDescription>
                        <FormControl>
                          <Textarea
                            data-testid="agent-knowledge"
                            placeholder="Paste reference docs, FAQs, or domain context here..."
                            className="min-h-[160px] font-mono text-sm"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </form>
              </Form>
            </TabsContent>

            <TabsContent value="json" className="mt-0 outline-none h-full">
              <div className="rounded-xl border border-zinc-800 overflow-hidden h-[600px] flex flex-col shadow-sm">
                <CodeEditor<AgentDraft>
                  value={{
                    name: agent.name,
                    description: agent.description ?? "",
                    role: agent.role ?? "",
                    systemPrompt: agent.systemPrompt ?? "",
                    model: agent.model ?? "gpt-5-mini",
                    temperature: agent.temperature ?? 1,
                    tools: agent.tools ?? [],
                    knowledge: agent.knowledge ?? "",
                  }}
                  onApply={applyCodeAgent}
                  validate={validateCodeAgent}
                  testIdPrefix="agent-code"
                  description="Edit this agent as JSON or YAML. Apply persists immediately."
                  className="flex-1"
                />
              </div>
            </TabsContent>

            <TabsContent value="playground" className="mt-0 outline-none">
              <AgentPlayground agentId={id} />
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}

interface PlaygroundTurn {
  role: "user" | "assistant";
  content: string;
  streaming?: boolean;
  error?: string;
}

function AgentPlayground({ agentId }: { agentId: string }) {
  const demo = useServerStatus().data?.demo === true;
  const [message, setMessage] = useState("");
  const [turns, setTurns] = useState<PlaygroundTurn[]>([]);
  const [streaming, setStreaming] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const send = async () => {
    const text = message.trim();
    if (!text || streaming) return;
    setMessage("");
    setTurns((t) => [...t, { role: "user", content: text }, { role: "assistant", content: "", streaming: true }]);
    setStreaming(true);

    const ac = new AbortController();
    abortRef.current = ac;

    try {
      const res = await fetch(`${import.meta.env.BASE_URL}api/agents/${agentId}/test`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: text }),
        signal: ac.signal,
      });
      if (!res.ok || !res.body) {
        const errText = await res.text().catch(() => "");
        setTurns((t) => {
          const copy = [...t];
          copy[copy.length - 1] = { role: "assistant", content: "", error: errText || `HTTP ${res.status}` };
          return copy;
        });
        return;
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        let idx;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          if (!frame.startsWith("data:")) continue;
          const json = frame.slice(5).trim();
          if (!json) continue;
          try {
            const ev = JSON.parse(json) as { type: string; text?: string; content?: string; error?: string };
            if (ev.type === "token" && ev.text) {
              setTurns((t) => {
                const copy = [...t];
                const last = copy[copy.length - 1];
                copy[copy.length - 1] = { ...last, content: (last.content ?? "") + ev.text };
                return copy;
              });
            } else if (ev.type === "done") {
              setTurns((t) => {
                const copy = [...t];
                copy[copy.length - 1] = { ...copy[copy.length - 1], content: ev.content ?? copy[copy.length - 1].content, streaming: false };
                return copy;
              });
            } else if (ev.type === "error") {
              setTurns((t) => {
                const copy = [...t];
                copy[copy.length - 1] = { ...copy[copy.length - 1], streaming: false, error: ev.error ?? "Stream error" };
                return copy;
              });
            }
          } catch {
            // ignore malformed frame
          }
        }
      }
      setTurns((t) => {
        const copy = [...t];
        const last = copy[copy.length - 1];
        if (last && last.streaming) copy[copy.length - 1] = { ...last, streaming: false };
        return copy;
      });
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      setTurns((t) => {
        const copy = [...t];
        copy[copy.length - 1] = { role: "assistant", content: "", error: err instanceof Error ? err.message : String(err) };
        return copy;
      });
    } finally {
      setStreaming(false);
      abortRef.current = null;
    }
  };

  return (
    <div className="bg-card border rounded-xl flex flex-col h-[600px]" data-testid="agent-playground">
      <div className="px-4 py-3 border-b flex items-center justify-between">
        <div className="flex items-center gap-2 min-w-0">
          <div className="text-sm font-medium">Playground</div>
          {demo && (
            <span
              className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800"
              data-testid="playground-demo-label"
              title="No OpenAI key is set, so replies are made-up sample text."
            >
              <Sparkles className="h-3 w-3" /> Demo replies, sample text
            </span>
          )}
        </div>
        {turns.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setTurns([])} disabled={streaming}>
            Clear
          </Button>
        )}
      </div>
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {turns.length === 0 && (
          <div className="text-sm text-muted-foreground text-center mt-12">
            Try a message to see how this agent responds. Save your changes first to test the latest prompt.
          </div>
        )}
        {turns.map((turn, i) => (
          <div key={i} className={`flex ${turn.role === "user" ? "justify-end" : "justify-start"}`}>
            <div
              className={`max-w-[80%] rounded-xl px-4 py-2.5 text-sm whitespace-pre-wrap ${
                turn.role === "user"
                  ? "bg-primary text-primary-foreground"
                  : turn.error
                    ? "bg-destructive/10 text-destructive border border-destructive/30"
                    : "bg-muted"
              }`}
              data-testid={`playground-turn-${i}`}
            >
              {turn.error ? `Error: ${turn.error}` : (turn.content || (turn.streaming ? "…" : ""))}
              {turn.streaming && !turn.error && (
                <Loader2 className="h-3 w-3 inline ml-1 animate-spin" />
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="border-t p-3 flex gap-2">
        <Input
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
          placeholder="Send a message…"
          disabled={streaming}
          data-testid="playground-input"
        />
        {streaming ? (
          <Button
            variant="destructive"
            onClick={() => abortRef.current?.abort()}
            data-testid="playground-cancel"
            className="gap-1"
          >
            Cancel
          </Button>
        ) : (
          <Button onClick={send} disabled={!message.trim()} data-testid="playground-send" className="gap-1">
            <Send className="h-4 w-4" /> Send
          </Button>
        )}
      </div>
    </div>
  );
}
