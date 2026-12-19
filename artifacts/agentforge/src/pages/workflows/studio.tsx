import { useEffect, useState, useCallback, useMemo, useRef, createContext, useContext } from "react";
import { useLocation, Link } from "wouter";
import { useQueryClient } from "@tanstack/react-query";
import {
  ReactFlow,
  Controls,
  Background,
  MiniMap,
  useNodesState,
  useEdgesState,
  addEdge,
  type Node,
  type Edge,
  type Connection,
  MarkerType,
  Handle,
  Position,
  ReactFlowProvider,
  useReactFlow,
} from "@xyflow/react";
import { 
  Save, Play, Settings2, BoxSelect, Trash2, ArrowLeft,
  TerminalSquare, GripHorizontal, ChevronRight, CheckCircle2, XCircle, AlertTriangle,
  Globe, Search, Braces, MessageSquare, Rocket,
  Undo2, Redo2, LayoutDashboard, History
} from "lucide-react";
import { autoLayout } from "@/lib/dagreLayout";
import { validateGraph } from "@/lib/validateGraph";
import { CodeEditor } from "@/components/CodeEditor";
import { TriggersPanel } from "./triggers-panel";
import { 
  useGetWorkflow, 
  useUpdateWorkflow, 
  useListAgents, 
  useCreateWorkflowRun,
  useListWorkflowRuns,
  usePublishWorkflow,
  useListWorkflowVersions,
  getListWorkflowVersionsQueryKey,
  getGetWorkflowQueryKey,
  updateWorkflow,
} from "@workspace/api-client-react";
import type { Workflow, WorkflowGraph as WorkflowInputGraph } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription } from "@/components/ui/sheet";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { useServerStatus } from "@/lib/server-status";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { format } from "date-fns";
import type { ComponentType } from "react";
import type { NodeProps } from "@xyflow/react";
import { StatusPill } from "@/components/run/StatusPill";
import { MissingPanel } from "@/pages/not-found";

export interface RunEvent {
  type: string;
  nodeId?: string | null;
  data?: Record<string, unknown>;
  createdAt?: string | number;
  seq?: number;
}

export type NodeStatus = "idle" | "running" | "finished" | "error";
export type ToolKind = "http_request" | "web_search" | "json_transform" | "slack_post_message";
export interface AgentForgeNodeData extends Record<string, unknown> {
  label?: string;
  agentId?: string | null;
  tool?: string | null;
  maxIterations?: number;
  config?: Record<string, unknown>;
  status?: NodeStatus;
  tokens?: string;
  tokenCount?: number;
  /** For orchestrator nodes: label of the child currently being invoked. */
  routedChildLabel?: string;
  /** For orchestrator nodes: current iteration / max iterations during a run. */
  iteration?: { current: number; max: number };
  /** On the run page: the model this step used, which may differ from the agent's model today. */
  runModel?: string;
}
export type AgentForgeNode = Node<AgentForgeNodeData>;

const TOOL_LABELS: Record<ToolKind, string> = {
  http_request: "HTTP Request",
  web_search: "Web Search",
  json_transform: "JSON Transform",
  slack_post_message: "Slack: Post Message",
};

interface SlackCredentialOption {
  id: string;
  name: string;
  kind: string;
}

export type AgentSummary = { name: string; model: string };

/** Lets canvas nodes show the assigned agent's name and model, not its id. */
export const AgentLookupContext = createContext<Map<string, AgentSummary>>(new Map());

export function agentLookupFrom(
  agents: ReadonlyArray<{ id: string; name: string; model: string }> | undefined,
): Map<string, AgentSummary> {
  return new Map((agents ?? []).map((a) => [a.id, { name: a.name, model: a.model }]));
}

interface CustomNodeProps {
  icon: React.ReactNode;
  title: string;
  data: AgentForgeNodeData;
  bg: string;
}

function CustomNode({ icon, title, data, bg }: CustomNodeProps) {
  const agentLookup = useContext(AgentLookupContext);
  const agent = data.agentId ? agentLookup.get(data.agentId) : undefined;
  const isRunning = data.status === "running";
  const toolLabel = data.tool ? (TOOL_LABELS[data.tool as ToolKind] ?? data.tool) : null;
  const isDone = data.status === "finished";
  const isError = data.status === "error";

  const stateClass = isRunning
    ? "af-node-running"
    : isError
      ? "af-node-error"
      : isDone
        ? "af-node-finished"
        : "";

  const tokens = data.tokens ?? "";
  // Three lines of the stream box at 12 px; more would push the newest words out of view.
  const tail = tokens.length > 60 ? "…" + tokens.slice(-60) : tokens;

  return (
    <div
      data-testid={`canvas-node-${data.status ?? "idle"}`}
      // A fixed width keeps a node from growing sideways into its neighbour
      // when streamed text arrives during a run.
      className={`rounded-md border bg-background shadow-sm w-[200px] overflow-hidden transition-colors ${stateClass}`}
    >
      <Handle type="target" position={Position.Left} className="w-2 h-4 rounded-sm bg-muted-foreground" />
      <div className={`px-3 py-2 border-b flex items-center gap-2 ${bg}`}>
        {icon}
        <span className="font-semibold text-sm">{title}</span>
        <div className="ml-auto flex items-center gap-1">
          {isRunning && (
            <span className="h-2 w-2 rounded-full bg-orange-500 animate-ping" />
          )}
          {isDone && <CheckCircle2 className="h-4 w-4 text-emerald-500" />}
          {isError && <XCircle className="h-4 w-4 text-destructive" />}
        </div>
      </div>
      <div className="p-3 text-xs flex flex-col gap-1">
        {data.label && <div className="font-medium text-[15px] leading-snug">{data.label}</div>}
        {agent && (
          <div className="text-muted-foreground truncate" title={`Agent: ${agent.name}`}>
            {agent.name === data.label ? (data.runModel ?? agent.model) : `${agent.name} · ${data.runModel ?? agent.model}`}
          </div>
        )}
        {(title === "Agent" || title === "Orchestrator") && !data.agentId && (
          <div className="text-amber-600">No agent picked yet</div>
        )}
        {toolLabel && <div className="text-muted-foreground truncate">{toolLabel}</div>}
        {(isRunning || (isDone && tokens)) && tokens && (
          <div
            data-testid="canvas-node-token-stream"
            className="mt-1 rounded border border-orange-500/30 bg-orange-500/5 p-1.5 font-mono text-[12px] leading-snug text-orange-700 dark:text-orange-300 max-h-16 overflow-hidden break-words"
          >
            <span key={data.tokenCount ?? 0} className="af-token-stream inline">{tail}</span>
            {isRunning && <span className="af-cursor" />}
          </div>
        )}
        {isRunning && !tokens && (
          <div className="mt-1 text-[12px] text-orange-500/80 font-mono">streaming<span className="af-cursor" /></div>
        )}
        {data.iteration && (
          <div
            data-testid="orchestrator-iteration"
            className="text-[11px] uppercase tracking-wider text-purple-500"
          >
            Round {data.iteration.current} of up to {data.iteration.max}
          </div>
        )}
        {data.routedChildLabel && (
          <div
            data-testid="orchestrator-routed-child"
            className="text-[11px] text-purple-600 dark:text-purple-400 truncate"
            title={`Calling child: ${data.routedChildLabel}`}
          >
            Calling {data.routedChildLabel}
          </div>
        )}
      </div>
      <Handle type="source" position={Position.Right} className="w-2 h-4 rounded-sm bg-muted-foreground" />
    </div>
  );
}

type AgentForgeNodeComponent = ComponentType<NodeProps<AgentForgeNode>>;

export const nodeTypes: Record<string, AgentForgeNodeComponent> = {
  input: ({ data }) => <CustomNode icon={<BoxSelect className="h-4 w-4" />} title="Input" data={data} bg="bg-blue-500/10 border-blue-500/50" />,
  output: ({ data }) => <CustomNode icon={<BoxSelect className="h-4 w-4" />} title="Output" data={data} bg="bg-emerald-500/10 border-emerald-500/50" />,
  orchestrator: ({ data }) => <CustomNode icon={<Settings2 className="h-4 w-4" />} title="Orchestrator" data={data} bg="bg-purple-500/10 border-purple-500/50" />,
  agent: ({ data }) => <CustomNode icon={<TerminalSquare className="h-4 w-4" />} title="Agent" data={data} bg="bg-orange-500/10 border-orange-500/50" />,
  tool: ({ data }) => <CustomNode icon={<BoxSelect className="h-4 w-4" />} title="Tool" data={data} bg="bg-zinc-500/10 border-zinc-500/50" />,
};

function ToolInspector({
  data,
  onChange,
}: {
  data: AgentForgeNodeData;
  onChange: (patch: Partial<AgentForgeNodeData>) => void;
}) {
  const tool = (data.tool as ToolKind | undefined) ?? "http_request";
  const config = (data.config as Record<string, unknown> | undefined) ?? {};

  const setConfig = (patch: Record<string, unknown>) => {
    const next = { ...config, ...patch };
    for (const k of Object.keys(patch)) {
      if (patch[k] === "" || patch[k] === undefined) delete next[k];
    }
    onChange({ config: next });
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label>Tool</Label>
        <Select
          value={tool}
          onValueChange={(val) => onChange({ tool: val, config: {} })}
        >
          <SelectTrigger data-testid="tool-kind-select">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="http_request">HTTP Request</SelectItem>
            <SelectItem value="web_search">Web Search</SelectItem>
            <SelectItem value="json_transform">JSON Transform</SelectItem>
            <SelectItem value="slack_post_message">Slack: Post Message</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {tool === "http_request" && (
        <>
          <div className="space-y-2">
            <Label>URL</Label>
            <Input
              data-testid="tool-config-url"
              placeholder="https://api.example.com/data"
              value={(config.url as string) || ""}
              onChange={(e) => setConfig({ url: e.target.value })}
            />
            <p className="text-[11px] text-muted-foreground">
              Use {"{{input}}"} to interpolate the upstream input. Leave blank to use the upstream input as the URL.
            </p>
          </div>
          <div className="space-y-2">
            <Label>Method</Label>
            <Select
              value={(config.method as string) || "GET"}
              onValueChange={(val) => setConfig({ method: val })}
            >
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {["GET", "POST", "PUT", "PATCH", "DELETE"].map((m) => (
                  <SelectItem key={m} value={m}>{m}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Body (optional)</Label>
            <Textarea
              placeholder="Raw request body. Use {{input}} to interpolate."
              value={(config.body as string) || ""}
              onChange={(e) => setConfig({ body: e.target.value })}
              className="font-mono text-xs min-h-[80px]"
            />
          </div>
          <div className="space-y-2">
            <Label>Allowed Hosts (optional)</Label>
            <Input
              placeholder="api.example.com, github.com"
              value={
                Array.isArray(config.allowedHosts)
                  ? (config.allowedHosts as string[]).join(", ")
                  : ""
              }
              onChange={(e) =>
                setConfig({
                  allowedHosts: e.target.value
                    .split(",")
                    .map((s) => s.trim())
                    .filter(Boolean),
                })
              }
            />
            <p className="text-[11px] text-muted-foreground">
              Private/loopback hosts are always blocked. Use this to further restrict to specific domains.
            </p>
          </div>
        </>
      )}

      {tool === "web_search" && (
        <div className="space-y-2">
          <Label>Query (optional)</Label>
          <Input
            data-testid="tool-config-query"
            placeholder="Defaults to upstream input. Use {{input}} to interpolate."
            value={(config.query as string) || ""}
            onChange={(e) => setConfig({ query: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">
            Uses DuckDuckGo's instant-answer API. No key required.
          </p>
        </div>
      )}

      {tool === "json_transform" && (
        <div className="space-y-2">
          <Label>Path (optional)</Label>
          <Input
            data-testid="tool-config-path"
            placeholder="e.g. data.results[0].title"
            value={(config.path as string) || ""}
            onChange={(e) => setConfig({ path: e.target.value })}
          />
          <p className="text-[11px] text-muted-foreground">
            Parses upstream input as JSON, then extracts this dot-path. Leave blank to pretty-print the whole value.
          </p>
        </div>
      )}

      {tool === "slack_post_message" && (
        <SlackToolFields config={config} setConfig={setConfig} />
      )}
    </div>
  );
}

function SlackToolFields({
  config,
  setConfig,
}: {
  config: Record<string, unknown>;
  setConfig: (patch: Record<string, unknown>) => void;
}) {
  const [creds, setCreds] = useState<SlackCredentialOption[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(`${import.meta.env.BASE_URL}api/credentials`, {
          credentials: "include",
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const all = (await res.json()) as SlackCredentialOption[];
        if (!cancelled) setCreds(all.filter((c) => c.kind === "slack_webhook"));
      } catch {
        if (!cancelled) setCreds([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);
  const credentialId = (config.credentialId as string) || "";
  return (
    <>
      <div className="space-y-2">
        <Label>Slack Webhook Credential</Label>
        {loading ? (
          <p className="text-xs text-muted-foreground">Loading…</p>
        ) : creds.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            No Slack webhooks yet. Add one under{" "}
            <a href={`${import.meta.env.BASE_URL}settings`} className="underline">
              Settings
            </a>
            , then come back.
          </p>
        ) : (
          <Select
            value={credentialId}
            onValueChange={(val) => setConfig({ credentialId: val })}
          >
            <SelectTrigger data-testid="slack-credential-select">
              <SelectValue placeholder="Pick a webhook…" />
            </SelectTrigger>
            <SelectContent>
              {creds.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>
      <div className="space-y-2">
        <Label>Message</Label>
        <Textarea
          data-testid="slack-message-input"
          placeholder="Post text. Use {{input}} to interpolate the upstream output."
          value={(config.message as string) || ""}
          onChange={(e) => setConfig({ message: e.target.value })}
          className="font-mono text-xs min-h-[80px]"
        />
        <p className="text-[11px] text-muted-foreground">
          Leave blank to post the upstream input verbatim. Slack mrkdwn supported.
        </p>
      </div>
    </>
  );
}

/**
 * Canonical, comparison-safe serialization of a workflow graph. Strips
 * React-Flow runtime fields (selected, dragging, measured, computed sizes,
 * etc.) and sorts node/edge keys so two semantically-equal graphs always
 * stringify to the same value. Used to drive the "draft ahead" pill — without
 * normalization, a single drag handle would falsely flag the draft as ahead.
 */
function canonicalGraph(g: unknown): string {
  if (!g || typeof g !== "object") return "";
  const graph = g as { nodes?: unknown[]; edges?: unknown[] };
  const cleanNode = (n: unknown) => {
    const node = (n ?? {}) as Record<string, unknown>;
    const pos = (node.position as { x?: number; y?: number } | undefined) ?? {};
    return {
      id: node.id ?? "",
      type: node.type ?? "",
      position: { x: Math.round(Number(pos.x ?? 0)), y: Math.round(Number(pos.y ?? 0)) },
      data: node.data ?? {},
    };
  };
  const cleanEdge = (e: unknown) => {
    const edge = (e ?? {}) as Record<string, unknown>;
    return {
      id: edge.id ?? "",
      source: edge.source ?? "",
      target: edge.target ?? "",
      label: edge.label ?? null,
    };
  };
  const nodes = (graph.nodes ?? []).map(cleanNode).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const edges = (graph.edges ?? []).map(cleanEdge).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  return JSON.stringify({ nodes, edges });
}

function PublishStatus({
  publishedVersionId,
  latestVersion,
  graphIsDraft,
}: {
  publishedVersionId: string | null;
  latestVersion: number | null;
  graphIsDraft: boolean;
}) {
  if (!publishedVersionId || latestVersion === null) {
    return (
      <span
        data-testid="publish-status"
        className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-500 font-medium"
        title="Triggers can't fire until the workflow is published"
      >
        Draft only
      </span>
    );
  }
  if (graphIsDraft) {
    return (
      <span
        data-testid="publish-status"
        className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border border-amber-500/30 bg-amber-500/10 text-amber-500 font-medium"
        title="The draft has unpublished changes. Triggers still use the last published version."
      >
        v{latestVersion} · draft ahead
      </span>
    );
  }
  return (
    <span
      data-testid="publish-status"
      className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-500 font-medium"
    >
      Published v{latestVersion}
    </span>
  );
}

function FlowCanvas({ workflowId }: { workflowId: string }) {
  const [, setLocation] = useLocation();
  const { data: workflow, isLoading } = useGetWorkflow(workflowId);
  // Fit the view only to the nodes the workflow opened with. On an empty
  // canvas, React Flow would otherwise run its first fit when the first node
  // is dropped and jump that node away from the cursor.
  const fitOnOpenRef = useRef<boolean | null>(null);
  if (workflow && fitOnOpenRef.current === null) {
    fitOnOpenRef.current = (workflow.graph?.nodes?.length ?? 0) > 0;
  }
  // `mutate` keeps its identity across renders; the mutation object does not.
  const { mutate: saveWorkflow } = useUpdateWorkflow();
  const createRun = useCreateWorkflowRun();
  const publishWorkflow = usePublishWorkflow();
  const { data: agents } = useListAgents();
  const { data: runs } = useListWorkflowRuns(workflowId);
  const { data: versions } = useListWorkflowVersions(workflowId);
  const { toast } = useToast();
  const queryClient = useQueryClient();
  
  const [nodes, setNodes, onNodesChange] = useNodesState<AgentForgeNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);
  const [selectedNode, setSelectedNode] = useState<AgentForgeNode | null>(null);
  
  const [activeTab, setActiveTab] = useState("canvas");
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved">("idle");
  const [runDrawerOpen, setRunDrawerOpen] = useState(false);
  const [runInput, setRunInput] = useState("");
  const isMobile = useIsMobile();
  const { data: serverStatus } = useServerStatus();
  const { screenToFlowPosition } = useReactFlow();
  const agentLookup = useMemo(() => agentLookupFrom(agents), [agents]);
  const validationErrors = validateGraph({ nodes, edges });

  const initRef = useRef(false);
  const lastSavedRef = useRef<string>("");
  const inFlightRef = useRef(false);
  const pendingRef = useRef<string | null>(null);
  const lastSeenRef = useRef<string>("");
  const latestGraphRef = useRef<{ nodes: Node[]; edges: Edge[] }>({ nodes: [], edges: [] });

  // Undo/redo: keep a `prevGraphRef` that always holds the *most recent
  // committed graph* (deep-cloned so future React-Flow mutations can't
  // retroactively corrupt history entries). The auto-save effect snapshots
  // this ref into the past stack BEFORE applying the new graph as the new
  // baseline, so each debounced commit produces exactly one history step.
  const historyRef = useRef<Array<{ nodes: AgentForgeNode[]; edges: Edge[] }>>([]);
  const futureRef = useRef<Array<{ nodes: AgentForgeNode[]; edges: Edge[] }>>([]);
  const prevGraphRef = useRef<{ nodes: AgentForgeNode[]; edges: Edge[] } | null>(null);
  const skipHistoryRef = useRef(false);
  const [historyTick, setHistoryTick] = useState(0);

  const cloneGraph = (g: { nodes: AgentForgeNode[]; edges: Edge[] }) =>
    JSON.parse(JSON.stringify(g)) as { nodes: AgentForgeNode[]; edges: Edge[] };

  // Normalize a graph for change-detection: strip React Flow's ephemeral
  // fields (selection state, measured dimensions, drag transients) that
  // mutate constantly without representing a user-meaningful edit. Without
  // this filter, the auto-save / history effect re-fires every time the
  // canvas selects, hovers, or measures a node — creating an infinite
  // setState loop because each "change" pushes new history → triggers
  // re-render → React Flow re-emits dimensions → repeat.
  const normalizeGraph = (g: { nodes: AgentForgeNode[]; edges: Edge[] }) =>
    JSON.stringify({
      nodes: g.nodes.map((n) => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: n.data,
      })),
      edges: g.edges.map((e) => ({
        id: e.id,
        source: e.source,
        target: e.target,
        sourceHandle: e.sourceHandle ?? null,
        targetHandle: e.targetHandle ?? null,
        type: e.type ?? null,
        label: e.label ?? null,
      })),
    });

  const undo = useCallback(() => {
    const prev = historyRef.current.pop();
    if (!prev) return;
    futureRef.current = [
      cloneGraph({ nodes: nodes as AgentForgeNode[], edges: edges as Edge[] }),
      ...futureRef.current.slice(0, 49),
    ];
    skipHistoryRef.current = true;
    prevGraphRef.current = cloneGraph(prev);
    setNodes(prev.nodes);
    setEdges(prev.edges);
    setHistoryTick((t) => t + 1);
  }, [nodes, edges, setNodes, setEdges]);

  const redo = useCallback(() => {
    const next = futureRef.current.shift();
    if (!next) return;
    historyRef.current = [
      ...historyRef.current.slice(-49),
      cloneGraph({ nodes: nodes as AgentForgeNode[], edges: edges as Edge[] }),
    ];
    skipHistoryRef.current = true;
    prevGraphRef.current = cloneGraph(next);
    setNodes(next.nodes);
    setEdges(next.edges);
    setHistoryTick((t) => t + 1);
  }, [nodes, edges, setNodes, setEdges]);

  const runAutoLayout = useCallback(() => {
    const laid = autoLayout(nodes as AgentForgeNode[], edges as Edge[], "LR");
    setNodes(laid);
    toast({ title: "Auto-layout applied", description: "Press Cmd/Ctrl+Z to undo." });
  }, [nodes, edges, setNodes, toast]);

  // `ready` flips in the same render that loads the graph, so the auto-save
  // effect never compares the empty initial canvas against the saved graph.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (workflow && !initRef.current) {
      initRef.current = true;
      if (workflow.graph) {
        const ns = (workflow.graph.nodes as AgentForgeNode[]) || [];
        const es = (workflow.graph.edges as Edge[]) || [];
        setNodes(ns);
        setEdges(es);
        lastSavedRef.current = normalizeGraph({ nodes: ns, edges: es });
        prevGraphRef.current = cloneGraph({ nodes: ns, edges: es });
      }
      setReady(true);
    }
  }, [workflow, setNodes, setEdges]);

  const onConnect = useCallback((params: Connection | Edge) => {
    setEdges((eds) => addEdge({ ...params, markerEnd: { type: MarkerType.ArrowClosed } }, eds));
  }, [setEdges]);

  // Keyboard shortcuts: ignore when typing in form fields. Cmd/Ctrl+S forces a
  // flush of pending edits, Z/Shift+Z drive undo/redo, D duplicates the
  // selected node, Backspace/Delete removes it.
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === "input" || tag === "textarea" || target?.isContentEditable) return;

      const meta = e.metaKey || e.ctrlKey;
      if (meta && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (meta && e.key.toLowerCase() === "s") {
        e.preventDefault();
        // Force-bump the saved-marker so the auto-save effect re-fires.
        lastSavedRef.current = "";
        setSaveStatus("saving");
        setNodes((nds) => nds.slice());
      } else if (meta && e.key.toLowerCase() === "d" && selectedNode) {
        e.preventDefault();
        const dup: AgentForgeNode = {
          ...selectedNode,
          id: `${selectedNode.type ?? "node"}-${Date.now()}`,
          position: {
            x: (selectedNode.position?.x ?? 0) + 40,
            y: (selectedNode.position?.y ?? 0) + 40,
          },
          selected: false,
        };
        setNodes((nds) => nds.concat(dup));
      } else if ((e.key === "Backspace" || e.key === "Delete") && selectedNode) {
        e.preventDefault();
        setNodes((nds) => nds.filter((n) => n.id !== selectedNode.id));
        setEdges((eds) => eds.filter((edge) => edge.source !== selectedNode.id && edge.target !== selectedNode.id));
        setSelectedNode(null);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [undo, redo, selectedNode, setNodes, setEdges]);

  const applyCodeGraph = useCallback(
    (next: { nodes: AgentForgeNode[]; edges: Edge[] }) => {
      setNodes(next.nodes);
      setEdges(next.edges);
      toast({ title: "Graph updated from code" });
      setActiveTab("canvas");
    },
    [setNodes, setEdges, toast],
  );

  const validateCodeGraph = useCallback((next: unknown): string | null => {
    if (
      !next ||
      typeof next !== "object" ||
      !Array.isArray((next as { nodes?: unknown }).nodes) ||
      !Array.isArray((next as { edges?: unknown }).edges)
    ) {
      return "Expected an object with `nodes` and `edges` arrays.";
    }
    return null;
  }, []);

  // Auto-save: serialize writes so a stale response can't overwrite newer state.
  // While a save is in flight, newer changes set `pendingRef` and fire after it resolves.
  useEffect(() => {
    latestGraphRef.current = { nodes: nodes as Node[], edges: edges as Edge[] };
    if (!ready) return;
    const graphStr = normalizeGraph({
      nodes: nodes as AgentForgeNode[],
      edges: edges as Edge[],
    });
    if (graphStr === lastSavedRef.current) {
      lastSeenRef.current = graphStr;
      return;
    }

    // React Flow hands us new arrays for measurements and selection too. Only
    // a real edit to the graph gets a history entry; anything else just keeps
    // the pending save alive.
    if (graphStr !== lastSeenRef.current) {
      lastSeenRef.current = graphStr;
      if (skipHistoryRef.current) {
        skipHistoryRef.current = false;
      } else if (prevGraphRef.current) {
        historyRef.current = [
          ...historyRef.current.slice(-49),
          cloneGraph(prevGraphRef.current),
        ];
        futureRef.current = [];
        setHistoryTick((t) => t + 1);
      }
      prevGraphRef.current = cloneGraph({
        nodes: nodes as AgentForgeNode[],
        edges: edges as Edge[],
      });
    }

    setSaveStatus("saving");

    const flush = (snapshot: string) => {
      const { nodes: ns, edges: es } = latestGraphRef.current;
      const payloadSnapshot = normalizeGraph({
        nodes: ns as AgentForgeNode[],
        edges: es as Edge[],
      });
      inFlightRef.current = true;
      saveWorkflow(
        {
          id: workflowId,
          data: {
            name: workflow?.name || "Workflow",
            graph: { nodes: ns, edges: es } as unknown as WorkflowInputGraph,
          },
        },
        {
          onSuccess: (saved) => {
            // Reopening the workflow, or opening a run of it, reads this cache.
            queryClient.setQueryData(getGetWorkflowQueryKey(workflowId), saved);
            lastSavedRef.current = payloadSnapshot;
            inFlightRef.current = false;
            if (pendingRef.current && pendingRef.current !== payloadSnapshot) {
              const next = pendingRef.current;
              pendingRef.current = null;
              flush(next);
            } else {
              pendingRef.current = null;
              setSaveStatus("saved");
              setTimeout(() => setSaveStatus("idle"), 2000);
            }
          },
          onError: () => {
            inFlightRef.current = false;
            pendingRef.current = null;
            setSaveStatus("idle");
            toast({ title: "Auto-save failed", variant: "destructive" });
          },
        },
      );
      void snapshot;
    };

    const timer = setTimeout(() => {
      if (inFlightRef.current) {
        pendingRef.current = graphStr;
      } else {
        flush(graphStr);
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [nodes, edges, ready, workflowId, workflow?.name, saveWorkflow, toast, queryClient]);

  // Leaving the editor (back arrow, another page, closing the tab) must not
  // drop an edit that is still waiting for the autosave timer.
  const readyRef = useRef(false);
  readyRef.current = ready;
  const workflowNameRef = useRef("Workflow");
  workflowNameRef.current = workflow?.name || "Workflow";
  useEffect(() => {
    const saveBeforeLeaving = (pageClosing: boolean) => {
      if (!readyRef.current) return;
      const { nodes: ns, edges: es } = latestGraphRef.current;
      const snapshot = normalizeGraph({ nodes: ns as AgentForgeNode[], edges: es as Edge[] });
      if (snapshot === lastSavedRef.current) return;
      lastSavedRef.current = snapshot;
      const graph = { nodes: ns, edges: es } as unknown as WorkflowInputGraph;
      const key = getGetWorkflowQueryKey(workflowId);
      queryClient.setQueryData<Workflow>(key, (old) => (old ? { ...old, graph } : old));
      // keepalive lets the request outlive a closing tab, but caps the body
      // at 64 KB, so it is only used when the page is going away.
      updateWorkflow(workflowId, { name: workflowNameRef.current, graph }, { keepalive: pageClosing })
        .then((saved) => queryClient.setQueryData(key, saved))
        .catch(() => {
          if (!pageClosing) toast({ title: "Auto-save failed", variant: "destructive" });
        });
    };
    const onPageHide = () => saveBeforeLeaving(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      saveBeforeLeaving(false);
    };
  }, [workflowId, queryClient, toast]);

  const onDragStart = (event: React.DragEvent, nodeType: string) => {
    event.dataTransfer.setData('application/reactflow', nodeType);
    event.dataTransfer.effectAllowed = 'move';
  };

  const onDrop = useCallback(
    (event: React.DragEvent) => {
      event.preventDefault();
      const raw = event.dataTransfer.getData('application/reactflow');
      if (!raw) return;
      const [type, toolKind] = raw.split(":");

      // Centre the new card under the cursor, wherever the canvas is panned.
      const drop = screenToFlowPosition({ x: event.clientX, y: event.clientY });
      const position = { x: drop.x - 100, y: drop.y - 30 };

      const baseLabel = type === "tool" && toolKind
        ? (TOOL_LABELS[toolKind as ToolKind] ?? toolKind)
        : `${type.charAt(0).toUpperCase() + type.slice(1)} node`;

      const data: AgentForgeNodeData = { label: baseLabel };
      if (type === "tool" && toolKind) {
        data.tool = toolKind;
        data.config = {};
      }

      const newNode = {
        id: `${type}-${Date.now()}`,
        type,
        position,
        data,
      };

      setNodes((nds) => nds.concat(newNode));
    },
    [setNodes, screenToFlowPosition]
  );

  const onDragOver = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
  }, []);

  const handleNodeClick = (_: React.MouseEvent, node: AgentForgeNode) => {
    setSelectedNode(node);
  };

  const updateNodeData = (id: string, newData: Partial<AgentForgeNodeData>) => {
    setNodes((nds) =>
      nds.map((node) => {
        if (node.id === id) {
          return { ...node, data: { ...node.data, ...newData } };
        }
        return node;
      })
    );
    if (selectedNode && selectedNode.id === id) {
      setSelectedNode({ ...selectedNode, data: { ...selectedNode.data, ...newData } });
    }
  };

  const openRunDialog = () => {
    // Start from the input node's example so the first run is one click.
    const inputNode = nodes.find((n) => n.type === "input");
    const example = inputNode?.data?.config?.exampleInput;
    if (!runInput.trim() && typeof example === "string") setRunInput(example);
    setRunDrawerOpen(true);
  };

  const startRun = () => {
    if (!runInput.trim()) return;
    if (validationErrors.length > 0) {
      toast({
        title: "This workflow can't run yet",
        description: validationErrors[0].message,
        variant: "destructive",
      });
      return;
    }
    createRun.mutate(
      { id: workflowId, data: { input: runInput } },
      {
        onSuccess: (run) => {
          setRunDrawerOpen(false);
          setLocation(`/workflows/${workflowId}/runs/${run.id}`);
        },
        onError: (err: unknown) => {
          const errObj = err as { data?: { details?: { message?: string }[]; error?: string } } | undefined;
          const detail = errObj?.data?.details?.[0]?.message
            ?? errObj?.data?.error
            ?? "The server would not start this run.";
          toast({ title: "Run rejected", description: detail, variant: "destructive" });
        }
      }
    );
  };

  if (isLoading) return <div className="p-8"><Skeleton className="h-full w-full" /></div>;
  if (!workflow) return <MissingPanel title="Workflow not found" href="/workflows" cta="Back to workflows" />;

  return (
    <AgentLookupContext.Provider value={agentLookup}>
    <div className="flex flex-col h-full overflow-hidden bg-background">
      <div className="border-b bg-card z-10 relative shrink-0 px-2 md:px-4 py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <Button variant="ghost" size="icon" onClick={() => setLocation("/workflows")} aria-label="Back to workflows">
          <ArrowLeft className="h-4 w-4" />
        </Button>
        <div className="flex items-center gap-2 min-w-0 flex-1 lg:flex-none">
          <h1 className="font-bold text-base md:text-lg truncate">{workflow.name}</h1>
          {saveStatus === "saving" && <span className="text-xs text-muted-foreground animate-pulse">Saving...</span>}
          {saveStatus === "saved" && <span className="text-xs text-emerald-600">Saved</span>}
          <span className="hidden sm:inline-flex">
            <PublishStatus
              publishedVersionId={workflow.publishedVersionId ?? null}
              latestVersion={versions?.[0]?.version ?? null}
              graphIsDraft={
                versions?.[0]
                  ? canonicalGraph({ nodes, edges }) !== canonicalGraph(versions[0].graph)
                  : false
              }
            />
          </span>
        </div>

        <Tabs value={activeTab} onValueChange={setActiveTab} className="order-last w-full lg:order-none lg:w-auto lg:ml-auto">
          <TabsList className="grid w-full grid-cols-5 lg:w-[440px]">
            <TabsTrigger value="canvas" className="text-xs sm:text-sm px-1">Canvas</TabsTrigger>
            <TabsTrigger value="json" className="text-xs sm:text-sm px-1">JSON</TabsTrigger>
            <TabsTrigger value="runs" className="text-xs sm:text-sm px-1">Runs</TabsTrigger>
            <TabsTrigger value="triggers" className="text-xs sm:text-sm px-1" data-testid="tab-triggers">Triggers</TabsTrigger>
            <TabsTrigger value="versions" className="text-xs sm:text-sm px-1" data-testid="tab-versions">Versions</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-2">
          <Button
            data-testid="button-publish"
            variant="outline"
            onClick={() => {
              if (validationErrors.length > 0) return;
              if (saveStatus === "saving") {
                toast({ title: "Still saving", description: "Try publishing again in a moment." });
                return;
              }
              publishWorkflow.mutate(
                { id: workflowId },
                {
                  onSuccess: (version) => {
                    toast({
                      title: `Published v${version.version}`,
                      description: "Triggers use this snapshot until you publish again.",
                    });
                    queryClient.invalidateQueries({ queryKey: getListWorkflowVersionsQueryKey(workflowId) });
                    queryClient.invalidateQueries({ queryKey: getGetWorkflowQueryKey(workflowId) });
                  },
                  onError: () => {
                    toast({ title: "Publish failed", variant: "destructive" });
                  },
                },
              );
            }}
            disabled={validationErrors.length > 0 || publishWorkflow.isPending}
            className="gap-2 hidden sm:inline-flex"
          >
            <Rocket className="h-4 w-4" />
            {publishWorkflow.isPending ? "Publishing..." : "Publish"}
          </Button>
          <Button
            onClick={openRunDialog}
            disabled={validationErrors.length > 0}
            title={validationErrors[0]?.message}
            data-testid="button-run"
            className="gap-2 bg-emerald-600 hover:bg-emerald-700 text-white disabled:bg-zinc-400 disabled:cursor-not-allowed"
          >
            <Play className="h-4 w-4" />
            Run
          </Button>
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden relative">
        {activeTab === "canvas" && (
          <>
            {/* Sidebar Palette */}
            <div className="hidden md:flex w-60 border-r bg-muted/20 flex-col p-4 gap-4 shrink-0 z-10 overflow-y-auto">
              <div>
                <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground mb-2">Flow</h3>
                <div className="grid gap-2">
                  {(["input", "output", "orchestrator", "agent"] as const).map((type) => (
                    <div
                      key={type}
                      data-testid={`palette-${type}`}
                      className="p-3 border rounded-md bg-card cursor-grab hover:border-primary transition-colors flex items-center gap-2 text-sm font-medium"
                      onDragStart={(e) => onDragStart(e, type)}
                      draggable
                    >
                      <GripHorizontal className="h-4 w-4 text-muted-foreground" />
                      {type.charAt(0).toUpperCase() + type.slice(1)}
                    </div>
                  ))}
                </div>
              </div>
              <div>
                <h3 className="font-semibold text-sm uppercase tracking-wider text-muted-foreground mb-2">Tools</h3>
                <div className="grid gap-2">
                  {([
                    { kind: "http_request", icon: <Globe className="h-4 w-4 text-muted-foreground" /> },
                    { kind: "web_search", icon: <Search className="h-4 w-4 text-muted-foreground" /> },
                    { kind: "json_transform", icon: <Braces className="h-4 w-4 text-muted-foreground" /> },
                    { kind: "slack_post_message", icon: <MessageSquare className="h-4 w-4 text-muted-foreground" /> },
                  ] as const).map((t) => (
                    <div
                      key={t.kind}
                      data-testid={`palette-tool-${t.kind}`}
                      className="p-3 border rounded-md bg-card cursor-grab hover:border-primary transition-colors flex items-center gap-2 text-sm font-medium"
                      onDragStart={(e) => onDragStart(e, `tool:${t.kind}`)}
                      draggable
                    >
                      {t.icon}
                      {TOOL_LABELS[t.kind]}
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Canvas */}
            <div className="flex-1 h-full relative" onDrop={onDrop} onDragOver={onDragOver}>
              <ReactFlow
                nodes={nodes}
                edges={edges}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onConnect={onConnect}
                onNodeClick={isMobile ? undefined : handleNodeClick}
                nodeTypes={nodeTypes}
                nodesDraggable={!isMobile}
                nodesConnectable={!isMobile}
                deleteKeyCode={isMobile ? null : undefined}
                fitView={fitOnOpenRef.current ?? false}
                fitViewOptions={{ maxZoom: 1, padding: 0.2 }}
                minZoom={0.2}
                proOptions={{ hideAttribution: true }}
                className="bg-zinc-50 dark:bg-zinc-950"
              >
                <Background color="#ccc" gap={16} />
                <Controls showInteractive={!isMobile} />
                {!isMobile && (
                  <MiniMap
                    pannable
                    zoomable
                    className="!bg-card border rounded-md"
                    data-testid="minimap"
                  />
                )}
              </ReactFlow>
              {validationErrors.length > 0 && nodes.length > 0 && (
                <div
                  data-testid="graph-validation-warning"
                  className="absolute top-3 left-3 z-20 flex items-center gap-2 text-xs text-amber-800 bg-amber-50 border border-amber-300 px-3 py-1.5 rounded-md shadow-sm max-w-[min(420px,calc(100%-24px))]"
                  title={validationErrors.map((e) => e.message).join("\n")}
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{validationErrors[0].message}</span>
                </div>
              )}
              {nodes.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none p-6">
                  <div className="text-center text-sm text-muted-foreground max-w-xs">
                    <div className="font-medium text-foreground mb-1">Empty canvas</div>
                    Drag an Input, an Agent and an Output from the left, then connect them by dragging from one dot to the next.
                  </div>
                </div>
              )}
              {isMobile && (
                <div
                  className="absolute left-14 right-3 bottom-3 z-20 rounded-lg border bg-card/95 backdrop-blur px-3 py-2 text-xs text-muted-foreground shadow-sm"
                  data-testid="mobile-canvas-note"
                >
                  Editing the canvas needs a wider screen. You can look around and run the workflow from here.
                </div>
              )}
              {/* Floating toolbar: undo / redo / auto-layout. Sits inside the
                  canvas area so it stays out of the inspector when it opens. */}
              <div className="absolute top-3 right-3 z-20 hidden md:flex gap-1 bg-card border rounded-md shadow-sm p-1">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={undo}
                  disabled={historyRef.current.length === 0}
                  title="Undo (Cmd/Ctrl+Z)"
                  data-testid="undo-button"
                >
                  <Undo2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={redo}
                  disabled={futureRef.current.length === 0}
                  title="Redo (Cmd/Ctrl+Shift+Z)"
                  data-testid="redo-button"
                >
                  <Redo2 className="h-3.5 w-3.5" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7"
                  onClick={runAutoLayout}
                  disabled={nodes.length === 0}
                  title="Auto-layout (dagre)"
                  data-testid="auto-layout-button"
                >
                  <LayoutDashboard className="h-3.5 w-3.5" />
                </Button>
                <span className="sr-only" data-testid="history-tick">{historyTick}</span>
              </div>
            </div>

            {/* Inspector */}
            {selectedNode && !isMobile && (
              <div className="w-80 border-l bg-card flex flex-col shrink-0 z-10 h-full overflow-y-auto shadow-xl">
                <div className="p-4 border-b flex items-center justify-between sticky top-0 bg-card z-20">
                  <h3 className="font-bold">Inspector</h3>
                  <Button variant="ghost" size="icon" onClick={() => setSelectedNode(null)}>
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="p-4 space-y-6">
                  <div className="space-y-2">
                    <Label>Node ID</Label>
                    <Input value={selectedNode.id} disabled className="bg-muted font-mono text-xs" />
                  </div>
                  
                  <div className="space-y-2">
                    <Label>Label</Label>
                    <Input 
                      value={selectedNode.data?.label as string || ""} 
                      onChange={(e) => updateNodeData(selectedNode.id, { label: e.target.value })} 
                    />
                  </div>

                  {(selectedNode.type === "agent" || selectedNode.type === "orchestrator") && (
                    <div className="space-y-2">
                      <Label>Assign Agent</Label>
                      <Select 
                        value={selectedNode.data?.agentId as string || ""} 
                        onValueChange={(val) => updateNodeData(selectedNode.id, { agentId: val })}
                      >
                        <SelectTrigger>
                          <SelectValue placeholder="Select an agent..." />
                        </SelectTrigger>
                        <SelectContent>
                          {agents?.map(a => (
                            <SelectItem key={a.id} value={a.id}>{a.name}</SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  )}

                  {selectedNode.type === "orchestrator" && (
                    <div className="space-y-2">
                      <Label htmlFor="orchestrator-max-iterations">Max rounds</Label>
                      <Input
                        id="orchestrator-max-iterations"
                        data-testid="orchestrator-max-iterations"
                        type="number"
                        min={1}
                        max={20}
                        value={
                          typeof selectedNode.data?.maxIterations === "number"
                            ? selectedNode.data.maxIterations
                            : ""
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          if (raw === "") {
                            updateNodeData(selectedNode.id, { maxIterations: undefined });
                            return;
                          }
                          const n = Math.max(1, Math.min(20, Math.floor(Number(raw))));
                          if (Number.isFinite(n)) {
                            updateNodeData(selectedNode.id, { maxIterations: n });
                          }
                        }}
                        placeholder="4"
                      />
                      <p className="text-xs text-muted-foreground">
                        How many planning rounds the orchestrator can use to call children. Default 4, max 20.
                      </p>
                    </div>
                  )}

                  {selectedNode.type === "tool" && (
                    <ToolInspector
                      data={selectedNode.data ?? {}}
                      onChange={(patch) => updateNodeData(selectedNode.id, patch)}
                    />
                  )}
                  
                  <Button 
                    variant="destructive" 
                    className="w-full mt-8"
                    onClick={() => {
                      setNodes((nds) => nds.filter(n => n.id !== selectedNode.id));
                      setSelectedNode(null);
                    }}
                  >
                    Remove Node
                  </Button>
                </div>
              </div>
            )}
          </>
        )}

        {activeTab === "json" && (
          <CodeEditor
            value={{ nodes, edges }}
            onApply={(next) => applyCodeGraph(next as { nodes: AgentForgeNode[]; edges: Edge[] })}
            validate={validateCodeGraph}
            testIdPrefix="workflow-code"
            description="Edit the workflow as JSON or YAML. Changes apply back to the canvas."
            className="flex-1"
          />
        )}

        {activeTab === "triggers" && (
          <TriggersPanel workflowId={workflow.id} />
        )}

        {activeTab === "versions" && (
          <VersionsPanel
            workflowId={workflow.id}
            currentGraph={{ nodes, edges } as { nodes: AgentForgeNode[]; edges: Edge[] }}
            versions={versions ?? []}
            publishedVersionId={workflow.publishedVersionId ?? null}
          />
        )}

        {activeTab === "runs" && (
          <div className="flex-1 p-8 overflow-auto">
            <h2 className="text-xl font-bold mb-6">Recent Runs for {workflow.name}</h2>
            {runs?.length === 0 ? (
              <p className="text-muted-foreground">No runs yet.</p>
            ) : (
              <div className="space-y-4 max-w-4xl">
                {runs?.map(run => (
                  <div key={run.id} className="p-4 border rounded-xl bg-card flex justify-between items-center">
                    <div>
                      <div className="font-semibold">Run {run.id.slice(0,8)}</div>
                      <div className="text-sm text-muted-foreground">{format(new Date(run.createdAt), "MMM d, yyyy h:mm a")}</div>
                    </div>
                    <div className="flex items-center gap-4">
                      <StatusPill status={run.status} />
                      <Link href={`/workflows/${workflow.id}/runs/${run.id}`}>
                        <Button variant="outline" size="sm">View <ChevronRight className="ml-1 h-4 w-4"/></Button>
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <Sheet open={runDrawerOpen} onOpenChange={setRunDrawerOpen}>
        <SheetContent className="w-full sm:max-w-[460px] flex flex-col">
          <SheetHeader>
            <SheetTitle>Run this workflow</SheetTitle>
            <SheetDescription>
              Give it something to work on. The next screen shows each step as it happens.
            </SheetDescription>
          </SheetHeader>
          <div className="py-4 space-y-3">
            <Label htmlFor="run-input">Input</Label>
            <Textarea
              id="run-input"
              data-testid="run-input"
              value={runInput}
              onChange={(e) => setRunInput(e.target.value)}
              placeholder="A topic, a question, an email to sort..."
              className="min-h-[140px]"
            />
            {serverStatus?.demo && (
              <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-3 py-2">
                Demo mode: no OpenAI key is set, so the agents answer with sample text and web search returns example.org links. Tools that call out, such as Slack and HTTP, still run for real.
              </p>
            )}
            <Button
              onClick={startRun}
              disabled={!runInput.trim() || createRun.isPending}
              className="w-full gap-2"
              data-testid="start-run-button"
            >
              <Play className="h-4 w-4" />
              {createRun.isPending ? "Starting..." : "Start run"}
            </Button>
          </div>
        </SheetContent>
      </Sheet>
    </div>
    </AgentLookupContext.Provider>
  );
}

export default function WorkflowStudio({ params }: { params: { id: string } }) {
  return (
    <ReactFlowProvider>
      <FlowCanvas workflowId={params.id} />
    </ReactFlowProvider>
  );
}

/**
 * Postgres jsonb hands keys back in its own order, so a saved version and the
 * draft can hold the same graph with keys shuffled. Sorting them keeps the two
 * sides lined up and stops identical nodes from counting as changed.
 */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

// The draft comes from the live canvas, so it carries the same UI state the
// server strips on save. Leaving it in would show fields no version has.
function withoutUiState<T extends object>(item: T, keys: string[]): Partial<T> {
  return Object.fromEntries(Object.entries(item).filter(([k]) => !keys.includes(k))) as Partial<T>;
}

function graphJson(graph: { nodes: AgentForgeNode[]; edges: Edge[] }): string {
  const nodes = graph.nodes.map((n) => withoutUiState(n, ["selected", "dragging", "measured", "resizing", "positionAbsolute"]));
  const edges = graph.edges.map((e) => withoutUiState(e, ["selected"]));
  return JSON.stringify({ nodes: sortKeys(nodes), edges: sortKeys(edges) }, null, 2);
}

interface VersionEntry {
  id: string;
  version: number;
  name: string;
  description?: string;
  graph: { nodes: AgentForgeNode[]; edges: Edge[] };
  publishedBy: string;
  publishedAt: string | Date;
}

function VersionsPanel({
  workflowId: _workflowId,
  currentGraph,
  versions,
  publishedVersionId,
}: {
  workflowId: string;
  currentGraph: { nodes: AgentForgeNode[]; edges: Edge[] };
  versions: VersionEntry[];
  publishedVersionId: string | null;
}) {
  const [selectedId, setSelectedId] = useState<string | "draft">(
    versions[0]?.id ?? "draft",
  );

  const selected = useMemo(
    () => versions.find((v) => v.id === selectedId) ?? null,
    [versions, selectedId],
  );

  // Diff is always "selected version vs current draft" — that's the most
  // useful comparison while editing. Picking another base would need a second
  // dropdown that adds clutter without enough value yet.
  const leftLabel = selected ? `v${selected.version}` : "Draft (current)";
  const leftGraph = selected ? selected.graph : currentGraph;
  const rightGraph = currentGraph;

  const leftJson = useMemo(() => graphJson(leftGraph), [leftGraph]);
  const rightJson = useMemo(() => graphJson(rightGraph), [rightGraph]);

  // Compute structural diffs (added / removed / modified node ids; same for edges).
  const diff = useMemo(() => {
    const leftNodes = new Map(leftGraph.nodes.map((n) => [n.id, n]));
    const rightNodes = new Map(rightGraph.nodes.map((n) => [n.id, n]));
    const leftEdges = new Map(leftGraph.edges.map((e) => [e.id, e]));
    const rightEdges = new Map(rightGraph.edges.map((e) => [e.id, e]));

    const addedNodes: string[] = [];
    const removedNodes: string[] = [];
    const modifiedNodes: string[] = [];
    rightNodes.forEach((n, id) => {
      const left = leftNodes.get(id);
      if (!left) {
        addedNodes.push(id);
        return;
      }
      // Compare data, type, and (rounded) position so position/type edits
      // also surface in the change counter — not just data tweaks.
      const lp = left.position ?? { x: 0, y: 0 };
      const np = n.position ?? { x: 0, y: 0 };
      const sameType = left.type === n.type;
      const samePos = Math.round(lp.x) === Math.round(np.x) && Math.round(lp.y) === Math.round(np.y);
      const sameData = JSON.stringify(sortKeys(left.data)) === JSON.stringify(sortKeys(n.data));
      if (!sameType || !samePos || !sameData) modifiedNodes.push(id);
    });
    leftNodes.forEach((_n, id) => {
      if (!rightNodes.has(id)) removedNodes.push(id);
    });

    const addedEdges: string[] = [];
    const removedEdges: string[] = [];
    rightEdges.forEach((_e, id) => {
      if (!leftEdges.has(id)) addedEdges.push(id);
    });
    leftEdges.forEach((_e, id) => {
      if (!rightEdges.has(id)) removedEdges.push(id);
    });

    return { addedNodes, removedNodes, modifiedNodes, addedEdges, removedEdges };
  }, [leftGraph, rightGraph]);

  return (
    <div className="flex-1 flex overflow-hidden" data-testid="versions-panel">
      <div className="w-72 border-r overflow-auto bg-card">
        <div className="px-4 py-3 border-b flex items-center gap-2 text-sm font-medium">
          <History className="h-4 w-4" /> Versions
        </div>
        <div className="p-2 space-y-1">
          <button
            className={`w-full text-left rounded-md p-2 text-sm hover:bg-muted ${selectedId === "draft" ? "bg-muted" : ""}`}
            onClick={() => setSelectedId("draft")}
            data-testid="version-draft"
          >
            <div className="font-medium">Draft (current)</div>
            <div className="text-xs text-muted-foreground">Unpublished working copy</div>
          </button>
          {versions.length === 0 && (
            <div className="text-xs text-muted-foreground p-2">
              No published versions yet. Click <span className="font-medium">Publish</span> to snapshot.
            </div>
          )}
          {versions.map((v) => (
            <button
              key={v.id}
              className={`w-full text-left rounded-md p-2 text-sm hover:bg-muted ${selectedId === v.id ? "bg-muted" : ""}`}
              onClick={() => setSelectedId(v.id)}
              data-testid={`version-${v.id}`}
            >
              <div className="font-medium flex items-center gap-2">
                v{v.version}
                {publishedVersionId === v.id && (
                  <Badge variant="secondary" className="text-[10px]">live</Badge>
                )}
              </div>
              <div className="text-xs text-muted-foreground">
                {format(new Date(v.publishedAt), "MMM d, h:mm a")}
              </div>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 flex flex-col overflow-hidden">
        <div className="px-4 py-3 border-b text-sm flex items-center gap-3 flex-wrap">
          <span className="font-medium">Comparing:</span>
          <Badge variant="outline">{leftLabel}</Badge>
          <ChevronRight className="h-3 w-3 text-muted-foreground" />
          <Badge variant="outline">Draft (current)</Badge>
          <span className="ml-auto flex items-center gap-3 text-xs text-muted-foreground">
            <span><span className="text-emerald-600">+{diff.addedNodes.length}</span> nodes</span>
            <span><span className="text-red-600">-{diff.removedNodes.length}</span> nodes</span>
            <span><span className="text-amber-600">~{diff.modifiedNodes.length}</span> changed</span>
            <span><span className="text-emerald-600">+{diff.addedEdges.length}</span> / <span className="text-red-600">-{diff.removedEdges.length}</span> edges</span>
          </span>
        </div>
        <div className="grid grid-cols-2 gap-px bg-border flex-1 overflow-hidden">
          <div className="bg-card flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 text-xs font-medium border-b text-muted-foreground">{leftLabel}</div>
            <pre className="flex-1 overflow-auto p-3 text-[11px] font-mono whitespace-pre">
{leftJson}
            </pre>
          </div>
          <div className="bg-card flex flex-col overflow-hidden">
            <div className="px-3 py-1.5 text-xs font-medium border-b text-muted-foreground">Draft (current)</div>
            <pre className="flex-1 overflow-auto p-3 text-[11px] font-mono whitespace-pre">
{rightJson}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}