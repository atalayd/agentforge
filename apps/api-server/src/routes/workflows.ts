import { Router, type IRouter } from "express";
import { and, eq, desc, sql, inArray } from "drizzle-orm";
import {
  db,
  agentsTable,
  workflowsTable,
  workflowVersionsTable,
  userTemplatesTable,
  type WorkflowGraph,
  type UserTemplateAgent,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";

const router: IRouter = Router();

const emptyGraph: WorkflowGraph = { nodes: [], edges: [] };

// React Flow keeps selection, drag and measured size on each node. They are
// screen state, so they are dropped before a graph is stored. Otherwise a
// click on a node would show up as a change in the version history.
const NODE_UI_KEYS = ["selected", "dragging", "measured", "resizing", "positionAbsolute"];
const EDGE_UI_KEYS = ["selected"];

function withoutKeys<T>(item: T, keys: string[]): T {
  if (!item || typeof item !== "object") return item;
  const copy = { ...(item as Record<string, unknown>) };
  for (const k of keys) delete copy[k];
  return copy as T;
}

function graphFromBody(raw: { nodes?: unknown; edges?: unknown }): WorkflowGraph {
  const nodes = Array.isArray(raw.nodes) ? (raw.nodes as WorkflowGraph["nodes"]) : [];
  const edges = Array.isArray(raw.edges) ? (raw.edges as WorkflowGraph["edges"]) : [];
  return {
    nodes: nodes.map((n) => withoutKeys(n, NODE_UI_KEYS)),
    edges: edges.map((e) => withoutKeys(e, EDGE_UI_KEYS)),
  };
}

router.get("/workflows", requireAuth, async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(workflowsTable)
    .where(eq(workflowsTable.userId, req.userId!))
    .orderBy(desc(workflowsTable.updatedAt));
  res.json(rows);
});

router.post("/workflows", requireAuth, async (req, res): Promise<void> => {
  const body = req.body ?? {};
  if (typeof body.name !== "string" || body.name.trim().length === 0) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  const graph: WorkflowGraph =
    body.graph && typeof body.graph === "object" ? graphFromBody(body.graph) : emptyGraph;
  const [row] = await db
    .insert(workflowsTable)
    .values({
      userId: req.userId!,
      name: body.name,
      description: typeof body.description === "string" ? body.description : "",
      graph,
    })
    .returning();
  req.audit?.({
    action: "workflow.create",
    resourceType: "workflow",
    resourceId: row.id,
    after: { name: row.name, description: row.description },
  });
  res.status(201).json(row);
});

router.get("/workflows/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [row] = await db
    .select()
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, req.userId!)));
  if (!row) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }
  res.json(row);
});

router.patch("/workflows/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const body = req.body ?? {};
  // Snapshot before so the audit row can show what actually changed.
  const [before] = await db
    .select()
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, req.userId!)));
  if (!before) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }
  const update: Record<string, unknown> = { updatedAt: new Date() };
  if (typeof body.name === "string") update.name = body.name;
  if (typeof body.description === "string") update.description = body.description;
  if (body.graph && typeof body.graph === "object") {
    update.graph = graphFromBody(body.graph);
  }
  // Tags are normalised to a deduped, trimmed string[] of at most 12 entries
  // and 32 chars each — guards against the UI accidentally sending massive
  // freeform input as tags.
  if (Array.isArray(body.tags)) {
    const cleaned = Array.from(
      new Set(
        (body.tags as unknown[])
          .filter((t): t is string => typeof t === "string")
          .map((t: string) => t.trim().slice(0, 32))
          .filter((t: string) => t.length > 0),
      ),
    ).slice(0, 12);
    update.tags = cleaned;
  }
  const [row] = await db
    .update(workflowsTable)
    .set(update)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, req.userId!)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }
  req.audit?.({
    action: "workflow.update",
    resourceType: "workflow",
    resourceId: row.id,
    before: { name: before.name, description: before.description, nodeCount: before.graph?.nodes?.length ?? 0 },
    after: { name: row.name, description: row.description, nodeCount: row.graph?.nodes?.length ?? 0 },
  });
  res.json(row);
});

router.delete("/workflows/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [row] = await db
    .delete(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, req.userId!)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }
  req.audit?.({
    action: "workflow.delete",
    resourceType: "workflow",
    resourceId: row.id,
    before: { name: row.name, description: row.description },
  });
  res.sendStatus(204);
});

router.post("/workflows/:id/duplicate", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [src] = await db
    .select()
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, req.userId!)));
  if (!src) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }
  const [row] = await db
    .insert(workflowsTable)
    .values({
      userId: req.userId!,
      name: `${src.name} (copy)`,
      description: src.description,
      graph: src.graph,
    })
    .returning();
  req.audit?.({
    action: "workflow.duplicate",
    resourceType: "workflow",
    resourceId: row.id,
    after: { name: row.name, fromWorkflowId: src.id },
  });
  res.status(201).json(row);
});

/**
 * Publish: snapshot the current draft into a new immutable workflow_versions
 * row, bump the workflow's publishedVersionId pointer to it. Triggered runs
 * (cron, webhook) will resolve to this snapshot, so editing the draft after
 * publish never affects scheduled fires until the user explicitly re-publishes.
 *
 * Idempotent in spirit: each call always creates a new row. The version
 * number increments per-workflow (1, 2, 3, …). We ignore the unique-index
 * collision possibility because publish requires user click; if two tabs race,
 * one gets a 23505 and we surface it as 409. (Rare; small UX cost vs. the
 * complexity of MAX-with-locking.)
 */
router.post("/workflows/:id/publish", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const userId = req.userId!;

  // Concurrent publishes (two tabs racing) can collide on the
  // (workflow_id, version) unique index. We catch Postgres unique-violation
  // (SQLSTATE 23505) and surface it as a clean 409 instead of a 500. We retry
  // once on the same transaction boundary because by then MAX() has shifted.
  const tryPublish = async () =>
    db.transaction(async (tx) => {
      const [wf] = await tx
        .select()
        .from(workflowsTable)
        .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, userId)));
      if (!wf) return { ok: false as const, status: 404, error: "Workflow not found" };

      const [maxRow] = await tx
        .select({ next: sql<number>`coalesce(max(${workflowVersionsTable.version}), 0) + 1` })
        .from(workflowVersionsTable)
        .where(eq(workflowVersionsTable.workflowId, id));
      const nextVersion = Number(maxRow?.next ?? 1);

      const [version] = await tx
        .insert(workflowVersionsTable)
        .values({
          workflowId: wf.id,
          version: nextVersion,
          name: wf.name,
          description: wf.description,
          // A draft saved before UI state was stripped still carries it.
          graph: graphFromBody(wf.graph),
          publishedBy: userId,
        })
        .returning();

      await tx
        .update(workflowsTable)
        .set({ publishedVersionId: version.id, updatedAt: new Date() })
        .where(eq(workflowsTable.id, id));

      return { ok: true as const, version };
    });

  let result: Awaited<ReturnType<typeof tryPublish>>;
  try {
    result = await tryPublish();
  } catch (err) {
    const code = (err as { code?: string } | null)?.code;
    if (code === "23505") {
      // Race: another publish bumped MAX() between our SELECT and INSERT.
      // Retry once — the second attempt will see the new MAX and succeed.
      try {
        result = await tryPublish();
      } catch (err2) {
        const code2 = (err2 as { code?: string } | null)?.code;
        if (code2 === "23505") {
          res.status(409).json({ error: "Concurrent publish in progress, please retry" });
          return;
        }
        throw err2;
      }
    } else {
      throw err;
    }
  }

  if (!result.ok) {
    res.status(result.status).json({ error: result.error });
    return;
  }

  req.audit?.({
    action: "workflow.publish",
    resourceType: "workflow",
    resourceId: id,
    after: { version: result.version.version, versionId: result.version.id, name: result.version.name },
  });
  res.status(201).json(result.version);
});

/**
 * List published versions of a workflow, newest first. Returns the full graph
 * snapshot for each so the diff viewer can compare any two without a follow-up
 * fetch — graphs are small JSON.
 */
router.get("/workflows/:id/versions", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const userId = req.userId!;

  // Authz: confirm the user owns the workflow before exposing version history.
  const [wf] = await db
    .select({ id: workflowsTable.id })
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, userId)));
  if (!wf) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }

  const rows = await db
    .select()
    .from(workflowVersionsTable)
    .where(eq(workflowVersionsTable.workflowId, id))
    .orderBy(desc(workflowVersionsTable.version));
  res.json(rows);
});

/**
 * Snapshot the current draft workflow + its agents into a personal
 * user_templates row. Re-uses the same agentKey:N indirection the built-in
 * catalog uses so instantiation later creates fresh agent rows from the
 * inline specs (the snapshot is decoupled from any later edits to the
 * source workflow or its agents).
 */
router.post("/workflows/:id/save-as-template", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const userId = req.userId!;
  const name = typeof req.body?.name === "string" ? req.body.name.trim().slice(0, 200) : "";
  const description =
    typeof req.body?.description === "string" ? req.body.description.slice(0, 1000) : "";

  const [wf] = await db
    .select()
    .from(workflowsTable)
    .where(and(eq(workflowsTable.id, id), eq(workflowsTable.userId, userId)));
  if (!wf) {
    res.status(404).json({ error: "Workflow not found" });
    return;
  }

  // Collect every distinct agentId referenced by an agent node so we can
  // freeze each agent definition into the template payload.
  const agentIds = Array.from(
    new Set(
      (wf.graph?.nodes ?? [])
        .filter((n) => n.type === "agent" && typeof n.data?.agentId === "string")
        .map((n) => n.data.agentId as string)
        .filter((s) => /^[0-9a-f-]{36}$/i.test(s)),
    ),
  );

  const agentRows =
    agentIds.length === 0
      ? []
      : await db
          .select()
          .from(agentsTable)
          .where(and(eq(agentsTable.userId, userId), inArray(agentsTable.id, agentIds)));

  // Map real agent UUIDs to stable per-template keys (agentKey:0, agentKey:1, …)
  // so the graph snapshot stays portable when we later instantiate it for the
  // same or another user.
  const idToKey = new Map<string, string>();
  const agents: UserTemplateAgent[] = agentRows.map((a, i) => {
    const key = String(i);
    idToKey.set(a.id, key);
    return {
      key,
      spec: {
        name: a.name,
        description: a.description,
        role: a.role,
        systemPrompt: a.systemPrompt,
        model: a.model,
        temperature: a.temperature,
        tools: a.tools,
        knowledge: a.knowledge,
      },
    };
  });

  const graph: WorkflowGraph = {
    nodes: (wf.graph?.nodes ?? []).map((n) => {
      if (n.type === "agent" && typeof n.data?.agentId === "string") {
        const key = idToKey.get(n.data.agentId);
        if (key) return { ...n, data: { ...n.data, agentId: `agentKey:${key}` } };
      }
      return n;
    }),
    edges: (wf.graph?.edges ?? []).map((e) => ({ ...e })),
  };

  const [row] = await db
    .insert(userTemplatesTable)
    .values({
      userId,
      name: name || `${wf.name} template`,
      description: description || wf.description,
      graph,
      agents,
      sourceWorkflowId: wf.id,
      nodeCount: graph.nodes.length,
    })
    .returning();

  req.audit?.({
    action: "template.save",
    resourceType: "userTemplate",
    resourceId: row.id,
    after: { name: row.name, sourceWorkflowId: wf.id, agentCount: agents.length },
  });
  res.status(201).json(row);
});

export default router;
