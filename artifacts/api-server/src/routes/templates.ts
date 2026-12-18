import { Router, type IRouter } from "express";
import { and, eq, desc } from "drizzle-orm";
import {
  db,
  agentsTable,
  workflowsTable,
  userTemplatesTable,
  type WorkflowGraph,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { TEMPLATES, getTemplate } from "../lib/templates";

const router: IRouter = Router();

router.get("/templates", async (_req, res): Promise<void> => {
  // Public: anyone can browse the catalog. No secrets or per-user data here.
  res.json(
    TEMPLATES.map((t) => ({
      slug: t.slug,
      name: t.name,
      category: t.category,
      tagline: t.tagline,
      description: t.description,
      nodeCount: t.graph.nodes.length,
      agentCount: t.agents.length,
    })),
  );
});

router.post(
  "/templates/:slug/instantiate",
  requireAuth,
  async (req, res): Promise<void> => {
    const tmpl = getTemplate(String(req.params.slug));
    if (!tmpl) {
      res.status(404).json({ error: "Template not found" });
      return;
    }

    // All-or-nothing: any failure rolls back the agent inserts so we never
    // leave orphaned agents behind.
    const wf = await db.transaction(async (tx) => {
      const agentKeyToId: Record<string, string> = {};
      for (const a of tmpl.agents) {
        const [row] = await tx
          .insert(agentsTable)
          .values({
            userId: req.userId!,
            name: a.spec.name,
            description: a.spec.description ?? "",
            role: a.spec.role ?? "worker",
            systemPrompt: a.spec.systemPrompt ?? "",
            model: a.spec.model ?? "gpt-5-mini",
            temperature: a.spec.temperature ?? 1,
            tools: a.spec.tools ?? [],
            knowledge: a.spec.knowledge ?? "",
          })
          .returning({ id: agentsTable.id });
        agentKeyToId[a.key] = row.id;
      }

      const graph: WorkflowGraph = {
        nodes: tmpl.graph.nodes.map((n) => {
          if (
            n.type === "agent" &&
            typeof n.data.agentId === "string" &&
            n.data.agentId.startsWith("agentKey:")
          ) {
            const key = n.data.agentId.slice("agentKey:".length);
            const realId = agentKeyToId[key];
            if (!realId) {
              throw new Error(`Template ${tmpl.slug} references unknown agent key: ${key}`);
            }
            return { ...n, data: { ...n.data, agentId: realId } };
          }
          return n;
        }),
        edges: tmpl.graph.edges.map((e) => ({ ...e })),
      };

      const [created] = await tx
        .insert(workflowsTable)
        .values({
          userId: req.userId!,
          name: tmpl.name,
          description: tmpl.description,
          graph,
        })
        .returning();
      return created;
    });
    req.audit?.({
      action: "template.instantiate",
      resourceType: "workflow",
      resourceId: wf.id,
      after: { templateSlug: tmpl.slug, name: wf.name, agentCount: tmpl.agents.length },
    });
    res.status(201).json(wf);
  },
);

/**
 * List the current user's personal templates (snapshots they saved from their
 * own workflows). Distinct surface from the public catalog above so the UI
 * can render them in their own section.
 */
router.get("/user-templates", requireAuth, async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(userTemplatesTable)
    .where(eq(userTemplatesTable.userId, req.userId!))
    .orderBy(desc(userTemplatesTable.createdAt));
  res.json(rows);
});

router.delete("/user-templates/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [row] = await db
    .delete(userTemplatesTable)
    .where(and(eq(userTemplatesTable.id, id), eq(userTemplatesTable.userId, req.userId!)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Template not found" });
    return;
  }
  req.audit?.({
    action: "template.delete",
    resourceType: "userTemplate",
    resourceId: id,
    before: { name: row.name },
  });
  res.sendStatus(204);
});

/**
 * Instantiate a *user* template — same shape and contract as the built-in
 * /templates/:slug/instantiate endpoint but the snapshot lives in our DB.
 * We intentionally keep them as separate routes (vs auto-merging in the
 * built-in lookup) so the audit trail and UX surface stays clear.
 */
router.post(
  "/user-templates/:id/instantiate",
  requireAuth,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const [tmpl] = await db
      .select()
      .from(userTemplatesTable)
      .where(and(eq(userTemplatesTable.id, id), eq(userTemplatesTable.userId, req.userId!)));
    if (!tmpl) {
      res.status(404).json({ error: "Template not found" });
      return;
    }

    const wf = await db.transaction(async (tx) => {
      const agentKeyToId: Record<string, string> = {};
      for (const a of tmpl.agents) {
        const [row] = await tx
          .insert(agentsTable)
          .values({
            userId: req.userId!,
            name: a.spec.name,
            description: a.spec.description ?? "",
            role: a.spec.role ?? "worker",
            systemPrompt: a.spec.systemPrompt ?? "",
            model: a.spec.model ?? "gpt-5-mini",
            temperature: a.spec.temperature ?? 1,
            tools: a.spec.tools ?? [],
            knowledge: a.spec.knowledge ?? "",
          })
          .returning({ id: agentsTable.id });
        agentKeyToId[a.key] = row.id;
      }

      const graph: WorkflowGraph = {
        nodes: tmpl.graph.nodes.map((n) => {
          if (
            n.type === "agent" &&
            typeof n.data.agentId === "string" &&
            n.data.agentId.startsWith("agentKey:")
          ) {
            const key = n.data.agentId.slice("agentKey:".length);
            const realId = agentKeyToId[key];
            if (!realId) {
              throw new Error(`Template ${tmpl.id} references unknown agent key: ${key}`);
            }
            return { ...n, data: { ...n.data, agentId: realId } };
          }
          return n;
        }),
        edges: tmpl.graph.edges.map((e) => ({ ...e })),
      };

      const [created] = await tx
        .insert(workflowsTable)
        .values({
          userId: req.userId!,
          name: tmpl.name,
          description: tmpl.description,
          graph,
        })
        .returning();
      return created;
    });
    req.audit?.({
      action: "template.instantiate",
      resourceType: "workflow",
      resourceId: wf.id,
      after: { userTemplateId: tmpl.id, name: wf.name, agentCount: tmpl.agents.length },
    });
    res.status(201).json(wf);
  },
);

export default router;
