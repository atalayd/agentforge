import { Link } from "wouter";
import { format } from "date-fns";
import { Plus, Users, Bot, TerminalSquare, BrainCircuit, Import } from "lucide-react";
import { useListAgents, useImportAgent } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { useState } from "react";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

export default function AgentsList() {
  const { data: agents, isLoading } = useListAgents();
  const [importPrompt, setImportPrompt] = useState("");
  const [isImporting, setIsImporting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const importAgent = useImportAgent();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const handleImport = () => {
    if (!importPrompt.trim()) return;
    setIsImporting(true);
    importAgent.mutate(
      { data: { source: importPrompt } },
      {
        onSuccess: () => {
          toast({ title: "Agent imported successfully" });
          setImportOpen(false);
          setImportPrompt("");
          queryClient.invalidateQueries({ queryKey: ["/api/agents"] });
        },
        onError: () => {
          toast({ title: "Failed to import agent", variant: "destructive" });
        },
        onSettled: () => {
          setIsImporting(false);
        }
      }
    );
  };

  return (
    <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="flex flex-col gap-8 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Agents</h1>
            <p className="text-muted-foreground mt-1">Each agent has its own instructions and model. Add them to any workflow.</p>
          </div>
          <div className="flex items-center gap-3">
            <Dialog open={importOpen} onOpenChange={setImportOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" className="gap-2">
                  <Import className="h-4 w-4" />
                  Import
                </Button>
              </DialogTrigger>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Import Agent</DialogTitle>
                  <DialogDescription>
                    Paste a prompt or JSON definition to generate a new agent automatically.
                  </DialogDescription>
                </DialogHeader>
                <Textarea 
                  value={importPrompt} 
                  onChange={(e) => setImportPrompt(e.target.value)}
                  placeholder="e.g. You are a senior frontend developer who outputs only complete React components..."
                  className="min-h-[200px]"
                />
                <DialogFooter>
                  <Button variant="outline" onClick={() => setImportOpen(false)}>Cancel</Button>
                  <Button onClick={handleImport} disabled={isImporting || !importPrompt.trim()}>
                    {isImporting ? "Importing..." : "Import Agent"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            <Link href="/agents/new">
              <Button className="gap-2">
                <Plus className="h-4 w-4" />
                Create Agent
              </Button>
            </Link>
          </div>
        </div>

        {isLoading ? (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 6 }).map((_, i) => (
              <Card key={i}>
                <CardHeader>
                  <Skeleton className="h-6 w-3/4 mb-2" />
                  <Skeleton className="h-4 w-1/2" />
                </CardHeader>
                <CardContent>
                  <Skeleton className="h-16 w-full" />
                </CardContent>
              </Card>
            ))}
          </div>
        ) : agents?.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center border border-dashed rounded-xl bg-muted/10">
            <Bot className="h-12 w-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-xl font-bold tracking-tight mb-2">No agents yet</h3>
            <p className="text-muted-foreground mb-6 max-w-md">
              Create your first agent to give it a role, prompt, and specialized tools.
            </p>
            <Link href="/agents/new">
              <Button>Create Agent</Button>
            </Link>
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {agents?.map((agent) => (
              <Link key={agent.id} href={`/agents/${agent.id}`}>
                <Card className="hover:border-primary/50 transition-colors cursor-pointer h-full flex flex-col group">
                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                        <BrainCircuit className="h-4 w-4" />
                      </div>
                      <div className="text-xs text-muted-foreground font-mono">
                        {agent.model}
                      </div>
                    </div>
                    <CardTitle className="text-lg group-hover:text-primary transition-colors">{agent.name}</CardTitle>
                    <CardDescription className="line-clamp-1">{agent.role}</CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1">
                    <p className="text-sm text-muted-foreground line-clamp-3">
                      {agent.description || "No description provided."}
                    </p>
                  </CardContent>
                  <CardFooter className="pt-4 border-t text-xs text-muted-foreground flex justify-between">
                    <div className="flex items-center gap-1">
                      <TerminalSquare className="h-3 w-3" />
                      {agent.tools?.length || 0} tools
                    </div>
                    <div>
                      {format(new Date(agent.updatedAt), "MMM d")}
                    </div>
                  </CardFooter>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}