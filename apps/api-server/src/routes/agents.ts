import { Router, type IRouter } from "express";
import { and, eq, desc } from "drizzle-orm";
import { db, agentsTable } from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import { chatComplete } from "../lib/ai";

const router: IRouter = Router();

router.get("/agents", requireAuth, async (req, res): Promise<void> => {
  const rows = await db
    .select()
    .from(agentsTable)
    .where(eq(agentsTable.userId, req.userId!))
    .orderBy(desc(agentsTable.updatedAt));
  res.json(rows);
});

router.post("/agents", requireAuth, async (req, res): Promise<void> => {
  const body = req.body ?? {};
  if (typeof body.name !== "string" || body.name.trim().length === 0) {
    res.status(400).json({ error: "name is required" });
    return;
  }
  const [row] = await db
    .insert(agentsTable)
    .values({
      userId: req.userId!,
      name: body.name,
      description: body.description ?? "",
      role: body.role ?? "worker",
      systemPrompt: body.systemPrompt ?? "",
      model: body.model ?? "gpt-5-mini",
      temperature: typeof body.temperature === "number" ? body.temperature : 1,
      tools: Array.isArray(body.tools) ? body.tools : [],
      knowledge: body.knowledge ?? "",
    })
    .returning();
  req.audit?.({
    action: "agent.create",
    resourceType: "agent",
    resourceId: row.id,
    after: { name: row.name, role: row.role, model: row.model },
  });
  res.status(201).json(row);
});

router.get("/agents/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [row] = await db
    .select()
    .from(agentsTable)
    .where(and(eq(agentsTable.id, id), eq(agentsTable.userId, req.userId!)));
  if (!row) {
    res.status(404).json({ error: "Agent not found" });
    return;
  }
  res.json(row);
});

router.patch("/agents/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const body = req.body ?? {};
  const [before] = await db
    .select()
    .from(agentsTable)
    .where(and(eq(agentsTable.id, id), eq(agentsTable.userId, req.userId!)));
  if (!before) {
    res.status(404).json({ error: "Agent not found" });
    return;
  }
  const update: Record<string, unknown> = { updatedAt: new Date() };
  for (const k of ["name", "description", "role", "systemPrompt", "model", "knowledge"] as const) {
    if (typeof body[k] === "string") update[k] = body[k];
  }
  if (typeof body.temperature === "number") update.temperature = body.temperature;
  if (Array.isArray(body.tools)) update.tools = body.tools;
  const [row] = await db
    .update(agentsTable)
    .set(update)
    .where(and(eq(agentsTable.id, id), eq(agentsTable.userId, req.userId!)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Agent not found" });
    return;
  }
  req.audit?.({
    action: "agent.update",
    resourceType: "agent",
    resourceId: row.id,
    before: { name: before.name, role: before.role, model: before.model, systemPrompt: before.systemPrompt },
    after: { name: row.name, role: row.role, model: row.model, systemPrompt: row.systemPrompt },
  });
  res.json(row);
});

router.delete("/agents/:id", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const [row] = await db
    .delete(agentsTable)
    .where(and(eq(agentsTable.id, id), eq(agentsTable.userId, req.userId!)))
    .returning();
  if (!row) {
    res.status(404).json({ error: "Agent not found" });
    return;
  }
  req.audit?.({
    action: "agent.delete",
    resourceType: "agent",
    resourceId: row.id,
    before: { name: row.name, role: row.role, model: row.model },
  });
  res.sendStatus(204);
});

/**
 * One-shot agent invocation for the in-editor playground. Bypasses workflows
 * entirely — no run row, no events, no token accounting persistence — so the
 * user can iterate on a system prompt without polluting their run history.
 *
 * Streams as SSE: each chunk is `data: {"type":"token","text":"…"}` and the
 * final frame is `data: {"type":"done","content":"…","usage":{…}}`.
 *
 * Hard caps message length and output tokens so a runaway prompt can't bill
 * a fortune. The mock provider returns canned text in dev — same UX shape.
 */
router.post("/agents/:id/test", requireAuth, async (req, res): Promise<void> => {
  const id = String(req.params.id);
  const message = typeof req.body?.message === "string" ? req.body.message.slice(0, 8000) : "";
  if (!message.trim()) {
    res.status(400).json({ error: "message is required" });
    return;
  }
  const [agent] = await db
    .select()
    .from(agentsTable)
    .where(and(eq(agentsTable.id, id), eq(agentsTable.userId, req.userId!)));
  if (!agent) {
    res.status(404).json({ error: "Agent not found" });
    return;
  }

  res.setHeader("Content-Type", "text/event-stream");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  res.setHeader("X-Accel-Buffering", "no");
  res.flushHeaders?.();

  // Append the agent's knowledge block to the system prompt the same way the
  // executor does, so playground responses match production behaviour.
  const sys =
    (agent.systemPrompt ?? "") +
    (agent.knowledge ? `\n\n--- Reference knowledge ---\n${agent.knowledge}` : "");

  try {
    const result = await chatComplete({
      model: agent.model ?? "gpt-5-mini",
      maxCompletionTokens: 1024,
      messages: [
        { role: "system", content: sys },
        { role: "user", content: message },
      ],
    });
    const content = result.content ?? "";
    // Chunk the response into ~20-char pseudo-tokens so the UI shows a
    // typing animation even when the underlying provider isn't streaming.
    // (Live OpenAI streaming would need provider-level wiring; this keeps
    // the playground self-contained.)
    const step = 24;
    for (let i = 0; i < content.length; i += step) {
      res.write(
        `data: ${JSON.stringify({ type: "token", text: content.slice(i, i + step) })}\n\n`,
      );
      // Tiny stagger so the browser actually paints between chunks.
      await new Promise((r) => setTimeout(r, 12));
    }
    res.write(
      `data: ${JSON.stringify({ type: "done", content })}\n\n`,
    );
    res.end();
  } catch (err) {
    req.log.error({ err, agentId: id }, "Agent playground call failed");
    res.write(
      `data: ${JSON.stringify({ type: "error", error: err instanceof Error ? err.message : String(err) })}\n\n`,
    );
    res.end();
  }
});

router.post("/agents/import", requireAuth, async (req, res): Promise<void> => {
  const source = req.body?.source;
  if (typeof source !== "string" || source.trim().length === 0) {
    res.status(400).json({ error: "source is required" });
    return;
  }

  // Try parsing JSON definition first
  try {
    const parsed = JSON.parse(source);
    if (parsed && typeof parsed === "object" && typeof parsed.name === "string") {
      const [row] = await db
        .insert(agentsTable)
        .values({
          userId: req.userId!,
          name: parsed.name,
          description: parsed.description ?? "",
          role: parsed.role ?? "worker",
          systemPrompt: parsed.systemPrompt ?? parsed.system_prompt ?? "",
          model: parsed.model ?? "gpt-5-mini",
          temperature: typeof parsed.temperature === "number" ? parsed.temperature : 1,
          tools: Array.isArray(parsed.tools) ? parsed.tools : [],
          knowledge: parsed.knowledge ?? "",
        })
        .returning();
      req.audit?.({
        action: "agent.import",
        resourceType: "agent",
        resourceId: row.id,
        after: { name: row.name, source: "json" },
      });
      res.status(201).json(row);
      return;
    }
  } catch {
    // not JSON — fall through to LLM extraction
  }

  // Use the LLM to derive a structured agent from the prompt.
  let extracted: Record<string, unknown> = {};
  try {
    const response = await chatComplete({
      model: "gpt-5-mini",
      maxCompletionTokens: 1024,
      responseFormat: "json_object",
      messages: [
        {
          role: "system",
          content:
            "Convert the user's free-form description of an AI agent into a JSON object with the keys: name (short), description (one sentence), role (worker|orchestrator|specialist), systemPrompt (a complete operational prompt for the agent), model (default to gpt-5-mini), tools (string[]), knowledge (string). Return only valid JSON.",
        },
        { role: "user", content: source },
      ],
    });
    extracted = JSON.parse(response.content ?? "{}");
  } catch (err) {
    req.log.error({ err }, "Agent import LLM extraction failed");
    extracted = { name: "Imported Agent", systemPrompt: source };
  }

  const [row] = await db
    .insert(agentsTable)
    .values({
      userId: req.userId!,
      name: typeof extracted.name === "string" && extracted.name.trim().length > 0 ? (extracted.name as string) : "Imported Agent",
      description: typeof extracted.description === "string" ? (extracted.description as string) : "",
      role: typeof extracted.role === "string" ? (extracted.role as string) : "worker",
      systemPrompt: typeof extracted.systemPrompt === "string" ? (extracted.systemPrompt as string) : source,
      model: typeof extracted.model === "string" ? (extracted.model as string) : "gpt-5-mini",
      temperature: typeof extracted.temperature === "number" ? (extracted.temperature as number) : 1,
      tools: Array.isArray(extracted.tools) ? (extracted.tools as string[]) : [],
      knowledge: typeof extracted.knowledge === "string" ? (extracted.knowledge as string) : "",
    })
    .returning();
  req.audit?.({
    action: "agent.import",
    resourceType: "agent",
    resourceId: row.id,
    after: { name: row.name, source: "llm-extracted" },
  });
  res.status(201).json(row);
});

export default router;
