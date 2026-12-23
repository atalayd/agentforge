import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { format } from "date-fns";
import { Plus, GitMerge, Copy, Trash2, MoreVertical, Network, Search, X, Bookmark, Tag } from "lucide-react";
import {
  useListWorkflows,
  useCreateWorkflow,
  useDuplicateWorkflow,
  useDeleteWorkflow,
  useUpdateWorkflow,
  useSaveWorkflowAsTemplate,
} from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/hooks/use-toast";
import { useQueryClient } from "@tanstack/react-query";

export default function WorkflowsList() {
  const [, setLocation] = useLocation();
  const { data: workflows, isLoading } = useListWorkflows();
  const createWorkflow = useCreateWorkflow();
  const duplicateWorkflow = useDuplicateWorkflow();
  const deleteWorkflow = useDeleteWorkflow();
  const updateWorkflow = useUpdateWorkflow();
  const saveAsTemplate = useSaveWorkflowAsTemplate();
  const { toast } = useToast();
  const queryClient = useQueryClient();

  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newDesc, setNewDesc] = useState("");

  const [search, setSearch] = useState("");
  const [activeTags, setActiveTags] = useState<string[]>([]);

  // Tag editor dialog state
  const [tagEditFor, setTagEditFor] = useState<{ id: string; name: string; tags: string[] } | null>(null);
  const [tagInput, setTagInput] = useState("");

  // Save-as-template dialog state
  const [saveTplFor, setSaveTplFor] = useState<{ id: string; name: string } | null>(null);
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState("custom");
  const [tplTagline, setTplTagline] = useState("");

  const allTags = useMemo(() => {
    const set = new Set<string>();
    workflows?.forEach((w) => w.tags?.forEach((t) => set.add(t)));
    return Array.from(set).sort();
  }, [workflows]);

  const filtered = useMemo(() => {
    if (!workflows) return [];
    const q = search.trim().toLowerCase();
    return workflows.filter((w) => {
      if (q && !w.name.toLowerCase().includes(q) && !(w.description ?? "").toLowerCase().includes(q)) return false;
      if (activeTags.length > 0) {
        const wt = w.tags ?? [];
        if (!activeTags.every((t) => wt.includes(t))) return false;
      }
      return true;
    });
  }, [workflows, search, activeTags]);

  const handleCreate = () => {
    if (!newName.trim()) return;
    createWorkflow.mutate(
      { data: { name: newName, description: newDesc, graph: { nodes: [], edges: [] } } },
      {
        onSuccess: (workflow) => {
          queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
          toast({ title: "Workflow created" });
          setCreateOpen(false);
          setLocation(`/workflows/${workflow.id}`);
        },
        onError: () => toast({ title: "Failed to create workflow", variant: "destructive" }),
      },
    );
  };

  const handleDuplicate = (id: string, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    duplicateWorkflow.mutate({ id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
        toast({ title: "Workflow duplicated" });
      },
      onError: () => toast({ title: "Failed to duplicate workflow", variant: "destructive" }),
    });
  };

  const handleDelete = (id: string, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    if (!confirm("Are you sure you want to delete this workflow?")) return;
    deleteWorkflow.mutate({ id }, {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
        toast({ title: "Workflow deleted" });
      },
      onError: () => toast({ title: "Failed to delete workflow", variant: "destructive" }),
    });
  };

  const openTagEditor = (w: { id: string; name: string; tags?: string[] | null }, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setTagEditFor({ id: w.id, name: w.name, tags: w.tags ?? [] });
    setTagInput("");
  };

  const saveTags = () => {
    if (!tagEditFor) return;
    updateWorkflow.mutate(
      { id: tagEditFor.id, data: { name: tagEditFor.name, tags: tagEditFor.tags } },
      {
        onSuccess: () => {
          queryClient.invalidateQueries({ queryKey: ["/api/workflows"] });
          toast({ title: "Tags saved" });
          setTagEditFor(null);
        },
        onError: () => toast({ title: "Failed to save tags", variant: "destructive" }),
      },
    );
  };

  const addTag = () => {
    if (!tagEditFor) return;
    const t = tagInput.trim();
    if (!t) return;
    if (tagEditFor.tags.includes(t)) { setTagInput(""); return; }
    setTagEditFor({ ...tagEditFor, tags: [...tagEditFor.tags, t].slice(0, 12) });
    setTagInput("");
  };

  const openSaveTemplate = (w: { id: string; name: string }, e: React.MouseEvent) => {
    e.preventDefault(); e.stopPropagation();
    setSaveTplFor(w);
    setTplName(w.name);
    setTplCategory("custom");
    setTplTagline("");
  };

  const submitSaveTemplate = () => {
    if (!saveTplFor) return;
    // Backend `SaveWorkflowAsTemplateBody` only carries name + description, so
    // fold the user-supplied category and tagline into a single description
    // string ("[category] tagline") instead of dropping one of them.
    const cat = tplCategory.trim();
    const tag = tplTagline.trim();
    const composed = [cat ? `[${cat}]` : null, tag || null].filter(Boolean).join(" ").trim();
    saveAsTemplate.mutate(
      {
        id: saveTplFor.id,
        data: {
          name: tplName.trim() || saveTplFor.name,
          description: composed || undefined,
        },
      },
      {
        onSuccess: () => {
          toast({ title: "Saved to My Templates" });
          setSaveTplFor(null);
        },
        onError: (err: unknown) => {
          const msg = err instanceof Error ? err.message : "Failed to save template";
          toast({ title: "Couldn't save", description: msg, variant: "destructive" });
        },
      },
    );
  };

  return (
    <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="flex flex-col gap-6 max-w-6xl mx-auto">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">Workflows</h1>
            <p className="text-muted-foreground mt-1">Each workflow is a canvas of agents and tools that you can run, replay and compare.</p>
          </div>
          <Dialog open={createOpen} onOpenChange={setCreateOpen}>
            <DialogTrigger asChild>
              <Button className="gap-2"><Plus className="h-4 w-4" /> New Workflow</Button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Create Workflow</DialogTitle>
                <DialogDescription>Name it now. You can change the name later.</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 py-4">
                <div className="space-y-2">
                  <Label htmlFor="name">Name</Label>
                  <Input id="name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. Content Publisher Pipeline" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="desc">Description (Optional)</Label>
                  <Textarea id="desc" value={newDesc} onChange={(e) => setNewDesc(e.target.value)} placeholder="What does this workflow do?" />
                </div>
              </div>
              <DialogFooter>
                <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
                <Button onClick={handleCreate} disabled={!newName.trim() || createWorkflow.isPending}>
                  {createWorkflow.isPending ? "Creating..." : "Create"}
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </div>

        <div className="flex flex-col gap-3">
          <div className="relative max-w-md">
            <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search workflows..."
              className="pl-9"
              data-testid="workflow-search"
            />
          </div>
          {allTags.length > 0 && (
            <div className="flex flex-wrap gap-2 items-center" data-testid="tag-filter-bar">
              <span className="text-xs text-muted-foreground mr-1">Tags:</span>
              {allTags.map((t) => {
                const active = activeTags.includes(t);
                return (
                  <Badge
                    key={t}
                    variant={active ? "default" : "outline"}
                    className="cursor-pointer select-none"
                    onClick={() =>
                      setActiveTags((prev) => (active ? prev.filter((x) => x !== t) : [...prev, t]))
                    }
                    data-testid={`tag-chip-${t}`}
                  >
                    {t}
                  </Badge>
                );
              })}
              {activeTags.length > 0 && (
                <Button variant="ghost" size="sm" className="h-6 text-xs gap-1" onClick={() => setActiveTags([])}>
                  <X className="h-3 w-3" /> Clear
                </Button>
              )}
            </div>
          )}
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
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-16 text-center border border-dashed rounded-xl bg-muted/10">
            <Network className="h-12 w-12 text-muted-foreground/50 mb-4" />
            <h3 className="text-xl font-bold tracking-tight mb-2">
              {workflows && workflows.length > 0 ? "No workflows match" : "No workflows yet"}
            </h3>
            <p className="text-muted-foreground mb-6 max-w-md">
              {workflows && workflows.length > 0
                ? "Try widening your search or clearing filters."
                : "Create a workflow to start connecting agents, inputs, and orchestrators on the visual canvas."}
            </p>
            {workflows && workflows.length === 0 && (
              <Button onClick={() => setCreateOpen(true)}>Create Workflow</Button>
            )}
          </div>
        ) : (
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {filtered.map((workflow) => (
              <Link key={workflow.id} href={`/workflows/${workflow.id}`}>
                <Card className="hover:border-primary/50 transition-colors cursor-pointer h-full flex flex-col group relative" data-testid={`workflow-card-${workflow.id}`}>
                  <div className="absolute right-2 top-2 opacity-0 group-hover:opacity-100 transition-opacity">
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={(e) => e.preventDefault()}>
                          <MoreVertical className="h-4 w-4" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                        <DropdownMenuItem onClick={(e) => handleDuplicate(workflow.id, e)}>
                          <Copy className="h-4 w-4 mr-2" /> Duplicate
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={(e) => openTagEditor(workflow, e)} data-testid={`edit-tags-${workflow.id}`}>
                          <Tag className="h-4 w-4 mr-2" /> Edit tags
                        </DropdownMenuItem>
                        <DropdownMenuItem onClick={(e) => openSaveTemplate(workflow, e)} data-testid={`save-template-${workflow.id}`}>
                          <Bookmark className="h-4 w-4 mr-2" /> Save as template
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem className="text-destructive focus:text-destructive" onClick={(e) => handleDelete(workflow.id, e)}>
                          <Trash2 className="h-4 w-4 mr-2" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>

                  <CardHeader className="pb-3">
                    <div className="flex items-center justify-between mb-1">
                      <div className="h-8 w-8 rounded-lg bg-primary/10 flex items-center justify-center text-primary">
                        <GitMerge className="h-4 w-4" />
                      </div>
                    </div>
                    <CardTitle className="text-lg group-hover:text-primary transition-colors pr-6">{workflow.name}</CardTitle>
                    <CardDescription className="line-clamp-1">{workflow.graph?.nodes?.length || 0} nodes</CardDescription>
                  </CardHeader>
                  <CardContent className="flex-1">
                    <p className="text-sm text-muted-foreground line-clamp-3">{workflow.description || "No description provided."}</p>
                    {workflow.tags && workflow.tags.length > 0 && (
                      <div className="flex flex-wrap gap-1 mt-3" data-testid={`tags-${workflow.id}`}>
                        {workflow.tags.map((t) => (
                          <Badge key={t} variant="secondary" className="text-[10px]">{t}</Badge>
                        ))}
                      </div>
                    )}
                  </CardContent>
                  <CardFooter className="pt-4 border-t text-xs text-muted-foreground flex justify-between">
                    <div>Updated {format(new Date(workflow.updatedAt), "MMM d")}</div>
                  </CardFooter>
                </Card>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Tag editor dialog */}
      <Dialog open={!!tagEditFor} onOpenChange={(o) => !o && setTagEditFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit tags</DialogTitle>
            <DialogDescription>Up to 12 tags, 32 chars each.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="flex flex-wrap gap-2 min-h-[2rem]">
              {tagEditFor?.tags.map((t) => (
                <Badge key={t} variant="secondary" className="gap-1">
                  {t}
                  <button
                    onClick={() => setTagEditFor(tagEditFor ? { ...tagEditFor, tags: tagEditFor.tags.filter((x) => x !== t) } : null)}
                    className="hover:text-destructive"
                    aria-label={`Remove ${t}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              {(!tagEditFor || tagEditFor.tags.length === 0) && (
                <span className="text-xs text-muted-foreground">No tags yet</span>
              )}
            </div>
            <div className="flex gap-2">
              <Input
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addTag(); } }}
                placeholder="Add tag…"
                data-testid="tag-input"
              />
              <Button variant="outline" onClick={addTag}>Add</Button>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setTagEditFor(null)}>Cancel</Button>
            <Button onClick={saveTags} disabled={updateWorkflow.isPending}>
              {updateWorkflow.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Save as template dialog */}
      <Dialog open={!!saveTplFor} onOpenChange={(o) => !o && setSaveTplFor(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Save as template</DialogTitle>
            <DialogDescription>
              Snapshot this workflow's graph + agents into your personal templates.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1">
              <Label>Name</Label>
              <Input value={tplName} onChange={(e) => setTplName(e.target.value)} data-testid="tpl-name" />
            </div>
            <div className="space-y-1">
              <Label>Category</Label>
              <Input value={tplCategory} onChange={(e) => setTplCategory(e.target.value)} placeholder="custom" />
            </div>
            <div className="space-y-1">
              <Label>Tagline (optional)</Label>
              <Input value={tplTagline} onChange={(e) => setTplTagline(e.target.value)} placeholder="One-line description" />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveTplFor(null)}>Cancel</Button>
            <Button onClick={submitSaveTemplate} disabled={saveAsTemplate.isPending} data-testid="tpl-submit">
              {saveAsTemplate.isPending ? "Saving…" : "Save template"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
