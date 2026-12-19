export type GraphNode = { id: string; type?: string; data?: Record<string, unknown> };
export type GraphEdge = { id?: string; source: string; target: string };
export type Graph = { nodes: GraphNode[]; edges: GraphEdge[] };

export type GraphValidationError = { code: string; message: string };

export function validateGraph(graph: Graph | null | undefined): GraphValidationError[] {
  const errors: GraphValidationError[] = [];
  const nodes = graph?.nodes ?? [];
  const edges = graph?.edges ?? [];

  if (nodes.length === 0) {
    errors.push({ code: "empty", message: "Workflow has no nodes." });
    return errors;
  }

  const inputs = nodes.filter((n) => n.type === "input");
  const outputs = nodes.filter((n) => n.type === "output");
  const runners = nodes.filter(
    (n) => n.type === "agent" || n.type === "orchestrator",
  );

  if (inputs.length === 0) {
    errors.push({
      code: "missing_input",
      message: "Add an Input node so the workflow has a starting point.",
    });
  } else if (inputs.length > 1) {
    errors.push({
      code: "multiple_inputs",
      message: "Only one Input node is supported per workflow.",
    });
  }

  if (runners.length === 0) {
    errors.push({
      code: "missing_runner",
      message:
        "Add an Agent or Orchestrator node to do the work.",
    });
  }

  const incoming = new Map<string, number>();
  const outgoing = new Map<string, number>();
  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const e of edges) {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
    incoming.set(e.target, (incoming.get(e.target) ?? 0) + 1);
    outgoing.set(e.source, (outgoing.get(e.source) ?? 0) + 1);
  }

  // Output nodes must be reached by at least one edge.
  for (const out of outputs) {
    if ((incoming.get(out.id) ?? 0) === 0) {
      errors.push({
        code: "dangling_output",
        message: `Output node "${(out.data?.label as string) || out.id}" isn't connected to anything yet.`,
      });
    }
  }

  // Tool nodes must declare a tool kind.
  for (const t of nodes.filter((n) => n.type === "tool")) {
    const kind = t.data?.tool;
    if (!kind || typeof kind !== "string") {
      errors.push({
        code: "tool_missing_kind",
        message: `Tool node "${(t.data?.label as string) || t.id}" needs a tool picked in the inspector.`,
      });
    }
  }

  // Agent / orchestrator nodes should have an outbound edge or be terminal at an output.
  // A node an orchestrator delegates to hands its result back to the
  // orchestrator, so it does not need an outgoing edge of its own.
  const orchestratorIds = new Set(nodes.filter((n) => n.type === "orchestrator").map((n) => n.id));
  const delegated = new Set(
    edges.filter((e) => orchestratorIds.has(e.source)).map((e) => e.target),
  );

  for (const r of runners) {
    if (delegated.has(r.id)) continue;
    if ((outgoing.get(r.id) ?? 0) === 0 && outputs.length > 0) {
      errors.push({
        code: "dangling_runner",
        message: `Node "${(r.data?.label as string) || r.id}" doesn't lead anywhere. Connect it to an Output or another node.`,
      });
    }
  }

  // Cycle detection (Kahn's algorithm). The executor requires a DAG.
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeIds.has(e.source) || !nodeIds.has(e.target)) continue;
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
    adj.get(e.source)!.push(e.target);
  }
  const queue: string[] = [];
  for (const [id, d] of inDeg) if (d === 0) queue.push(id);
  let visited = 0;
  while (queue.length) {
    const id = queue.shift()!;
    visited += 1;
    for (const nxt of adj.get(id) ?? []) {
      inDeg.set(nxt, (inDeg.get(nxt) ?? 1) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  if (visited !== nodes.length) {
    errors.push({
      code: "cycle",
      message:
        "The workflow loops back on itself. Remove the loop before running it.",
    });
  }

  return errors;
}
