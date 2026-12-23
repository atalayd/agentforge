import { eq, asc, and } from "drizzle-orm";
import {
  db,
  agentsTable,
  runsTable,
  runEventsTable,
  type Workflow,
  type WorkflowNode,
  type WorkflowEdge,
  type Agent,
} from "@workspace/db";
import { runStreamHub } from "./runStream";
import { logger } from "./logger";
import { chatStream, chatComplete, demoMode, type ChatMessage, type UsageSink } from "./ai";
import { runTool } from "./tools";

export type UsageTotals = {
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

/**
 * Adds each model call to the run's running totals and publishes the new
 * totals as a "usage" event, so the run view can count up while it runs.
 */
export function makeUsageSink(totals: UsageTotals, publish: (t: UsageTotals) => Promise<void>): UsageSink {
  return async (u) => {
    totals.inputTokens += u.inputTokens;
    totals.outputTokens += u.outputTokens;
    totals.costUsd += u.costUsd;
    await publish({ ...totals });
  };
}

type EmitFn = (
  type: string,
  nodeId: string | null,
  data: Record<string, unknown>,
) => Promise<void>;

// Runs executing in this process, so Stop can end them. The signal is checked
// before every step and passed to model calls, so a stopped run makes no
// further calls.
const activeRuns = new Map<string, AbortController>();

export function stopRun(runId: string): void {
  activeRuns.get(runId)?.abort();
}

function topoOrder(nodes: WorkflowNode[], edges: WorkflowEdge[]): WorkflowNode[] {
  const inDeg = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const n of nodes) {
    inDeg.set(n.id, 0);
    adj.set(n.id, []);
  }
  for (const e of edges) {
    if (!inDeg.has(e.target) || !adj.has(e.source)) continue;
    inDeg.set(e.target, (inDeg.get(e.target) ?? 0) + 1);
    adj.get(e.source)!.push(e.target);
  }
  const queue: string[] = [];
  for (const [id, d] of inDeg) if (d === 0) queue.push(id);
  const order: WorkflowNode[] = [];
  while (queue.length) {
    const id = queue.shift()!;
    const node = nodes.find((n) => n.id === id);
    if (node) order.push(node);
    for (const nxt of adj.get(id) ?? []) {
      inDeg.set(nxt, (inDeg.get(nxt) ?? 1) - 1);
      if (inDeg.get(nxt) === 0) queue.push(nxt);
    }
  }
  if (order.length !== nodes.length) {
    throw new Error(
      "Workflow graph contains a cycle. Remove the cycle before running.",
    );
  }
  return order;
}

/**
 * Ids of the nodes a path from an Input node reaches. A node dropped on the
 * canvas and never wired up should not run (an unconnected Slack node would
 * post). Graphs without an Input node keep the old rule: everything runs.
 */
export function reachableFromInput(nodes: WorkflowNode[], edges: WorkflowEdge[]): Set<string> {
  const starts = nodes.filter((n) => n.type === "input").map((n) => n.id);
  if (starts.length === 0) return new Set(nodes.map((n) => n.id));
  const seen = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    const id = queue.shift()!;
    for (const e of edges) {
      if (e.source === id && !seen.has(e.target)) {
        seen.add(e.target);
        queue.push(e.target);
      }
    }
  }
  return seen;
}

function safeFnName(s: string): string {
  // OpenAI tool names must match ^[a-zA-Z0-9_-]+$
  const cleaned = s.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 60);
  return cleaned || "child";
}

async function runAgentNode(
  node: WorkflowNode,
  agent: Agent,
  inputText: string,
  emit: EmitFn,
  onUsage: UsageSink,
  signal: AbortSignal,
): Promise<string> {
  const messages = [
    {
      role: "system" as const,
      content: [
        agent.systemPrompt || "You are a helpful AI agent.",
        agent.knowledge ? `\n\nReference knowledge:\n${agent.knowledge}` : "",
      ].join(""),
    },
    { role: "user" as const, content: inputText },
  ];

  const model = agent.model || "gpt-5-mini";

  let full = "";
  try {
    for await (const delta of chatStream({ model, messages, onUsage, signal })) {
      full += delta;
      await emit("token", node.id, { delta });
    }
  } catch (err) {
    if (!signal.aborted) logger.error({ err, agentId: agent.id, model }, "Agent inference failed");
    throw err;
  }
  signal.throwIfAborted();

  return full.trim();
}

interface OrchestratorChild {
  node: WorkflowNode;
  agent?: Agent;
  fnName: string;
  description: string;
}

/**
 * Runs an orchestrator node. Unlike a plain agent, an orchestrator:
 * 1. Sees its directly-connected downstream nodes as callable "tools".
 * 2. Iteratively asks the LLM to either call a child (with an input string)
 *    or return final text.
 * 3. Forwards each tool call into the corresponding child node, emitting the
 *    same node.started/finished events used by the linear path so the canvas
 *    visualization stays consistent.
 *
 * Returns: { output, claimed } where `claimed` is the set of downstream nodes
 * whose execution the orchestrator owned, so the linear loop can skip them.
 */
async function runOrchestratorNode(
  node: WorkflowNode,
  agent: Agent,
  inputText: string,
  children: OrchestratorChild[],
  outputs: Map<string, string>,
  emit: EmitFn,
  maxIterations: number,
  userId: string,
  onUsage: UsageSink,
  signal: AbortSignal,
): Promise<{ output: string; claimed: Set<string> }> {
  const claimed = new Set<string>();

  if (children.length === 0) {
    // No children to route to — degrade to a normal agent call.
    const out = await runAgentNode(node, agent, inputText, emit, onUsage, signal);
    return { output: out, claimed };
  }

  const tools = children.map((c) => ({
    type: "function" as const,
    function: {
      name: c.fnName,
      description: c.description,
      parameters: {
        type: "object",
        properties: {
          input: {
            type: "string",
            description: "The input string to send to this child node.",
          },
        },
        required: ["input"],
        additionalProperties: false,
      },
    },
  }));

  const fnNameToChild = new Map(children.map((c) => [c.fnName, c]));

  const systemPrompt = [
    agent.systemPrompt ||
      "You are an orchestrator. Decide which connected child should handle the user's request, then return a final answer.",
    agent.knowledge ? `\n\nReference knowledge:\n${agent.knowledge}` : "",
    `\n\nYou can call any of these children: ${children.map((c) => c.fnName).join(", ")}. Call a child by invoking its function with an "input" string. After receiving its output, either call another child or write your final answer.`,
  ].join("");

  const messages: ChatMessage[] = [
    { role: "system", content: systemPrompt },
    { role: "user", content: inputText },
  ];

  const model = agent.model || "gpt-5-mini";
  const MAX_ROUNDS = Math.max(1, Math.min(20, Math.floor(maxIterations) || 4));

  await emit("orchestrator.started", node.id, {
    maxIterations: MAX_ROUNDS,
    children: children.map((c) => ({
      childId: c.node.id,
      label: c.node.data?.label ?? c.fnName,
      fnName: c.fnName,
    })),
  });

  for (let round = 0; round < MAX_ROUNDS; round++) {
    signal.throwIfAborted();
    await emit("orchestrator.iteration", node.id, {
      iteration: round + 1,
      maxIterations: MAX_ROUNDS,
    });
    const completion = await chatComplete({
      model,
      maxCompletionTokens: 4096,
      messages,
      tools,
      toolChoice: round === MAX_ROUNDS - 1 ? "none" : "auto",
      onUsage,
      signal,
    });

    const toolCalls = completion.toolCalls;

    if (toolCalls.length === 0) {
      const text = completion.content ?? "";
      if (text) await emit("token", node.id, { delta: text });
      return { output: text.trim(), claimed };
    }

    // Push assistant message preserving tool_calls so the API accepts the tool replies.
    messages.push({
      role: "assistant",
      content: completion.content ?? null,
      tool_calls: toolCalls.map((tc) => ({
        id: tc.id,
        type: "function" as const,
        function: { name: tc.function.name, arguments: tc.function.arguments },
      })),
    });

    for (const call of toolCalls) {
      signal.throwIfAborted();
      const child = fnNameToChild.get(call.function.name);
      if (!child) {
        messages.push({
          role: "tool",
          tool_call_id: call.id,
          content: `Unknown child "${call.function.name}".`,
        });
        continue;
      }

      let parsedInput = inputText;
      try {
        const args = JSON.parse(call.function.arguments || "{}");
        if (typeof args.input === "string") parsedInput = args.input;
      } catch {
        /* fall back to raw input */
      }

      await emit("orchestrator.routed", node.id, {
        toChildId: child.node.id,
        toChildLabel: child.node.data?.label ?? child.fnName,
        toChildType: child.node.type,
        fnName: child.fnName,
        input: parsedInput,
      });

      let childOutput = "";
      claimed.add(child.node.id);
      await emit("node.started", child.node.id, {
        type: child.node.type,
        label: child.node.data?.label,
        input: parsedInput,
        viaOrchestrator: node.id,
        // Saved so a past run shows the model it used, even after the agent changes.
        model: child.agent ? child.agent.model || "gpt-5-mini" : undefined,
      });
      try {
        if (child.node.type === "agent" && child.agent) {
          childOutput = await runAgentNode(child.node, child.agent, parsedInput, emit, onUsage, signal);
        } else if (child.node.type === "tool") {
          const toolKind = (child.node.data?.tool as string | undefined) ?? "";
          childOutput = await runTool(toolKind, parsedInput, child.node.data?.config, userId);
        } else {
          childOutput = parsedInput;
        }
        outputs.set(child.node.id, childOutput);
        await emit("node.finished", child.node.id, { output: childOutput });
      } catch (err) {
        signal.throwIfAborted();
        const msg = err instanceof Error ? err.message : String(err);
        await emit("node.error", child.node.id, { error: msg });
        childOutput = `[error: ${msg}]`;
      }

      messages.push({
        role: "tool",
        tool_call_id: call.id,
        content: childOutput || "(no output)",
      });
    }
  }

  // Hit max rounds without a final assistant message — collapse what we have.
  const summary = messages
    .filter((m) => m.role === "tool")
    .map((m) => (typeof m.content === "string" ? m.content : ""))
    .filter(Boolean)
    .join("\n\n");
  return { output: summary.trim(), claimed };
}

export async function executeWorkflow(
  runId: string,
  workflow: Workflow,
  userId: string,
  input: string,
): Promise<void> {
  const controller = new AbortController();
  activeRuns.set(runId, controller);
  const signal = controller.signal;

  let seq = 0;
  const emit: EmitFn = async (type, nodeId, data) => {
    // A stopped run records nothing more, so a reload shows where it stopped.
    if (signal.aborted) return;
    try {
      const [row] = await db
        .insert(runEventsTable)
        .values({
          runId,
          seq: ++seq,
          type,
          nodeId: nodeId ?? undefined,
          data,
        })
        .returning();
      runStreamHub.publish(runId, row);
    } catch (err) {
      logger.error({ err, type, nodeId }, "Failed to persist run event");
    }
  };

  await emit("run.started", null, { input, demo: demoMode });

  const nodes = workflow.graph.nodes;
  const edges = workflow.graph.edges;

  const outputs = new Map<string, string>();
  const claimedByOrchestrator = new Set<string>();
  const agentMap = new Map<string, Agent>();
  const usageAccum: UsageTotals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
  const recordUsage = makeUsageSink(usageAccum, (t) => emit("usage", null, t));
  // A call cut off by Stop reports nothing with a real key either, so the
  // stored totals match the last totals the run page showed.
  const onUsage: UsageSink = (u) => (signal.aborted ? undefined : recordUsage(u));

  let finalOutput = "";
  let failed = false;
  let errorMsg = "";
  let ordered: WorkflowNode[] = [];

  try {
    // Anything that can throw before/inside the loop must live inside this
    // try so the run is properly marked failed and terminal events fire —
    // otherwise the run is stuck in `running` forever (e.g. cyclic graph).
    const reachable = reachableFromInput(nodes, edges);
    ordered = topoOrder(nodes, edges).filter((n) => reachable.has(n.id));

    // Pre-load all agents referenced
    const agentIds = Array.from(
      new Set(
        nodes
          .map((n) => n.data?.agentId)
          .filter((a): a is string => typeof a === "string" && a.length > 0),
      ),
    );
    if (agentIds.length > 0) {
      const rows = await db.select().from(agentsTable).where(eq(agentsTable.userId, userId));
      for (const r of rows) {
        if (agentIds.includes(r.id)) agentMap.set(r.id, r);
      }
    }

    for (const node of ordered) {
      signal.throwIfAborted();
      // Skip nodes that an orchestrator has already executed via tool-call routing.
      if (claimedByOrchestrator.has(node.id)) continue;

      const incoming = edges.filter((e) => e.target === node.id);
      let nodeInput = "";
      if (node.type === "input") {
        nodeInput = input;
      } else if (incoming.length === 0) {
        nodeInput = input;
      } else {
        const parts: string[] = [];
        for (const e of incoming) {
          const out = outputs.get(e.source);
          if (out !== undefined) parts.push(out);
          await emit("message", null, {
            edgeId: e.id,
            from: e.source,
            to: e.target,
            content: out ?? "",
          });
        }
        nodeInput = parts.join("\n\n").trim() || input;
      }

      const nodeAgent = node.data?.agentId ? agentMap.get(node.data.agentId) : undefined;
      await emit("node.started", node.id, {
        type: node.type,
        label: node.data?.label,
        input: nodeInput,
        model: nodeAgent ? nodeAgent.model || "gpt-5-mini" : undefined,
      });

      try {
        let nodeOutput = nodeInput;
        if (node.type === "input") {
          nodeOutput = input;
        } else if (node.type === "output") {
          nodeOutput = nodeInput;
          finalOutput = nodeInput;
        } else if (node.type === "tool") {
          const toolKind = (node.data?.tool as string | undefined) ?? "";
          if (!toolKind) {
            throw new Error(`Tool node "${node.data?.label ?? node.id}" has no tool selected`);
          }
          nodeOutput = await runTool(toolKind, nodeInput, node.data?.config, userId);
        } else if (node.type === "agent") {
          const agentId = node.data?.agentId;
          if (!agentId) {
            throw new Error(`Node "${node.data?.label ?? node.id}" has no agent assigned`);
          }
          const agent = agentMap.get(agentId);
          if (!agent) {
            throw new Error(`Agent ${agentId} not found`);
          }
          nodeOutput = await runAgentNode(node, agent, nodeInput, emit, onUsage, signal);
        } else if (node.type === "orchestrator") {
          const agentId = node.data?.agentId;
          if (!agentId) {
            throw new Error(`Orchestrator "${node.data?.label ?? node.id}" has no agent assigned`);
          }
          const agent = agentMap.get(agentId);
          if (!agent) {
            throw new Error(`Agent ${agentId} not found`);
          }
          const childIds = edges.filter((e) => e.source === node.id).map((e) => e.target);
          const children: OrchestratorChild[] = childIds
            .map((cid) => nodes.find((n) => n.id === cid))
            .filter((n): n is WorkflowNode => !!n && (n.type === "agent" || n.type === "tool"))
            .map((cn) => {
              const cAgent = cn.data?.agentId ? agentMap.get(cn.data.agentId) : undefined;
              const label = cn.data?.label ?? cAgent?.name ?? cn.id;
              const description = cn.type === "agent"
                ? `Delegate to the "${label}" agent. ${cAgent?.description ?? ""}`.trim()
                : `Invoke the "${label}" tool.`;
              return {
                node: cn,
                agent: cAgent,
                fnName: safeFnName(`${cn.type}_${label}`),
                description,
              };
            });

          const rawMax: unknown = node.data?.maxIterations;
          let maxIterations = 4;
          if (typeof rawMax === "number" && Number.isFinite(rawMax) && rawMax > 0) {
            maxIterations = rawMax;
          } else if (typeof rawMax === "string" && rawMax.trim() !== "") {
            const parsed = Number(rawMax);
            if (Number.isFinite(parsed) && parsed > 0) maxIterations = parsed;
          }
          const result = await runOrchestratorNode(
            node,
            agent,
            nodeInput,
            children,
            outputs,
            emit,
            maxIterations,
            userId,
            onUsage,
            signal,
          );
          nodeOutput = result.output;
          // Children the orchestrator chose not to call stay idle: they belong
          // to the orchestrator and never run on their own afterwards.
          for (const child of children) claimedByOrchestrator.add(child.node.id);
        }
        outputs.set(node.id, nodeOutput);
        await emit("node.finished", node.id, { output: nodeOutput });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        await emit("node.error", node.id, { error: msg });
        throw err;
      }
    }

    if (!finalOutput) {
      const outNode = [...ordered].reverse().find((n: WorkflowNode) => n.type === "output");
      if (outNode) finalOutput = outputs.get(outNode.id) ?? "";
      if (!finalOutput && ordered.length > 0) {
        finalOutput = outputs.get(ordered[ordered.length - 1].id) ?? "";
      }
    }
  } catch (err) {
    failed = true;
    errorMsg = err instanceof Error ? err.message : String(err);
  }

  // Persist usage on every terminal path (succeeded AND failed) so partial
  // costs from a half-finished run don't disappear. costUsd is stored as a
  // fixed-precision string because it's a numeric(10,6) column. Clamp at
  // the column max (9999.999999) so a runaway loop can never poison the
  // run-finalization write — we'd rather under-report than leave the run
  // stuck in `running` because Postgres rejected the update.
  const NUMERIC_10_6_MAX = 9999.999999;
  const clampedCost = Math.min(usageAccum.costUsd, NUMERIC_10_6_MAX);
  if (clampedCost !== usageAccum.costUsd) {
    logger.warn(
      { runId, raw: usageAccum.costUsd, clamped: clampedCost },
      "Run cost exceeded numeric(10,6) max — clamped before persist",
    );
  }
  const usagePatch = {
    inputTokens: usageAccum.inputTokens,
    outputTokens: usageAccum.outputTokens,
    costUsd: clampedCost.toFixed(6),
  };

  // Guard each terminal write so a usage-column failure can't strand the run
  // in `running`. We log and fall back to a usage-free patch.
  const safeUpdate = async (patch: Record<string, unknown>): Promise<void> => {
    try {
      // Status guard: only flip if still running. If a user cancelled mid-flight,
      // run.status is already 'cancelled' and we must not clobber it back to
      // succeeded/failed.
      await db
        .update(runsTable)
        .set(patch)
        .where(and(eq(runsTable.id, runId), eq(runsTable.status, "running")));
    } catch (err) {
      logger.error({ err, runId }, "Run finalize write failed — retrying without usage columns");
      const { inputTokens: _i, outputTokens: _o, costUsd: _c, ...minimal } = patch;
      void _i; void _o; void _c;
      try {
        await db
          .update(runsTable)
          .set(minimal)
          .where(and(eq(runsTable.id, runId), eq(runsTable.status, "running")));
      } catch (innerErr) {
        logger.error({ err: innerErr, runId }, "Run finalize fallback write also failed");
      }
    }
  };

  activeRuns.delete(runId);
  if (signal.aborted) {
    // Stop already marked the run cancelled and closed its stream. Keep what
    // the calls made before the stop used, so the runs list shows it.
    try {
      await db
        .update(runsTable)
        .set(usagePatch)
        .where(and(eq(runsTable.id, runId), eq(runsTable.status, "cancelled")));
    } catch (err) {
      logger.error({ err, runId }, "Could not save usage for a stopped run");
    }
    return;
  }

  if (failed) {
    await safeUpdate({ status: "failed", error: errorMsg, finishedAt: new Date(), ...usagePatch });
    await emit("run.failed", null, { error: errorMsg, usage: usageAccum });
  } else {
    await safeUpdate({ status: "succeeded", output: finalOutput, finishedAt: new Date(), ...usagePatch });
    await emit("run.finished", null, { output: finalOutput, usage: usageAccum });
  }

  runStreamHub.finish(runId);
}

export async function loadRunEvents(runId: string) {
  return db
    .select()
    .from(runEventsTable)
    .where(eq(runEventsTable.runId, runId))
    .orderBy(asc(runEventsTable.seq));
}
