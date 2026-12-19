import { useLocation } from "wouter";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { ArrowLeft, Save } from "lucide-react";
import { useCreateAgent } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from "@/components/ui/form";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";
import { AVAILABLE_TOOLS } from "@/lib/tools";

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

export default function AgentNew() {
  const [, setLocation] = useLocation();
  const createAgent = useCreateAgent();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const form = useForm<z.infer<typeof agentSchema>>({
    resolver: zodResolver(agentSchema),
    defaultValues: {
      name: "",
      description: "",
      role: "",
      systemPrompt: "You are a helpful AI assistant.",
      model: "gpt-5-mini",
      temperature: 1,
      tools: [],
      knowledge: "",
    },
  });

  function onSubmit(values: z.infer<typeof agentSchema>) {
    createAgent.mutate(
      { data: values },
      {
        onSuccess: (agent) => {
          queryClient.invalidateQueries({ queryKey: ["/api/agents"] });
          toast({ title: "Agent created successfully" });
          setLocation(`/agents/${agent.id}`);
        },
        onError: () => {
          toast({ title: "Failed to create agent", variant: "destructive" });
        },
      }
    );
  }

  return (
    <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="max-w-3xl mx-auto">
        <div className="mb-6 flex items-center gap-4">
          <Button variant="ghost" size="icon" onClick={() => setLocation("/agents")}>
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Create Agent</h1>
          </div>
        </div>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-8">
            <div className="bg-card border border-border rounded-xl p-6 space-y-6 shadow-sm">
              <div className="grid md:grid-cols-2 gap-6">
                <FormField
                  control={form.control}
                  name="name"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel>Agent Name</FormLabel>
                      <FormControl>
                        <Input placeholder="e.g. Data Analyst" {...field} />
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
                        <Input placeholder="e.g. Analyzer" {...field} />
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
                      <Textarea
                        placeholder="What does this agent do?"
                        className="resize-none"
                        {...field}
                      />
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
                      <Select onValueChange={field.onChange} defaultValue={field.value}>
                        <FormControl>
                          <SelectTrigger>
                            <SelectValue placeholder="Select a model" />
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
                      <FormDescription>Higher is more creative, lower is more precise.</FormDescription>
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
                      <Textarea
                        placeholder="You are a..."
                        className="min-h-[180px] font-mono text-sm"
                        {...field}
                      />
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
                        className="min-h-[140px] font-mono text-sm"
                        {...field}
                      />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <div className="flex justify-end pt-4 border-t">
                <Button type="submit" className="gap-2" disabled={createAgent.isPending}>
                  <Save className="h-4 w-4" />
                  {createAgent.isPending ? "Creating..." : "Create Agent"}
                </Button>
              </div>
            </div>
          </form>
        </Form>
      </div>
    </div>
  );
}
