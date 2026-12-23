import { Router, type IRouter } from "express";
import { and, eq, desc } from "drizzle-orm";
import { db, userTemplatesTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { TEMPLATES, getTemplate, createWorkflowFromTemplate } from "../lib/templates";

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

    const wf = await createWorkflowFromTemplate(req.userId!, tmpl);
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

    const wf = await createWorkflowFromTemplate(req.userId!, tmpl);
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
