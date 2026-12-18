import { Router, type IRouter } from "express";
import { and, eq, desc } from "drizzle-orm";
import { randomBytes } from "node:crypto";
import {
  db,
  workflowsTable,
  workflowTriggersTable,
  TRIGGER_KINDS,
  type TriggerKind,
} from "@workspace/db";
import { requireAuth } from "../middlewares/auth";
import {
  scheduleTrigger,
  unscheduleTrigger,
  isValidCron,
} from "../lib/scheduler";

const router: IRouter = Router();

function generateSecret(): string {
  // URL-safe 32-char token. Plenty of entropy and short enough to copy.
  return randomBytes(24).toString("base64url");
}

function isTriggerKind(v: unknown): v is TriggerKind {
  return typeof v === "string" && (TRIGGER_KINDS as readonly string[]).includes(v);
}

router.get(
  "/workflows/:id/triggers",
  requireAuth,
  async (req, res): Promise<void> => {
    const workflowId = String(req.params.id);
    const [workflow] = await db
      .select()
      .from(workflowsTable)
      .where(
        and(
          eq(workflowsTable.id, workflowId),
          eq(workflowsTable.userId, req.userId!),
        ),
      );
    if (!workflow) {
      res.status(404).json({ error: "Workflow not found" });
      return;
    }
    const rows = await db
      .select()
      .from(workflowTriggersTable)
      .where(eq(workflowTriggersTable.workflowId, workflowId))
      .orderBy(desc(workflowTriggersTable.createdAt));
    res.json(rows);
  },
);

router.post(
  "/workflows/:id/triggers",
  requireAuth,
  async (req, res): Promise<void> => {
    const workflowId = String(req.params.id);
    const body = req.body ?? {};

    if (!isTriggerKind(body.kind)) {
      res.status(400).json({
        error: `kind must be one of: ${TRIGGER_KINDS.join(", ")}`,
      });
      return;
    }

    const [workflow] = await db
      .select()
      .from(workflowsTable)
      .where(
        and(
          eq(workflowsTable.id, workflowId),
          eq(workflowsTable.userId, req.userId!),
        ),
      );
    if (!workflow) {
      res.status(404).json({ error: "Workflow not found" });
      return;
    }

    const cronExpression =
      typeof body.cronExpression === "string" ? body.cronExpression : null;
    if (body.kind === "cron") {
      if (!cronExpression || !isValidCron(cronExpression)) {
        res.status(400).json({
          error:
            "cronExpression is required for cron triggers and must be a valid 5-field cron expression (UTC).",
        });
        return;
      }
    }

    const [trigger] = await db
      .insert(workflowTriggersTable)
      .values({
        workflowId,
        userId: req.userId!,
        kind: body.kind,
        name: typeof body.name === "string" ? body.name : "",
        enabled: body.enabled !== false,
        secret: generateSecret(),
        cronExpression: body.kind === "cron" ? cronExpression : null,
        defaultInput:
          typeof body.defaultInput === "string" ? body.defaultInput : "",
      })
      .returning();

    if (trigger.kind === "cron" && trigger.enabled) {
      scheduleTrigger(trigger);
    }

    res.status(201).json(trigger);
  },
);

router.patch(
  "/triggers/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const body = req.body ?? {};

    const [existing] = await db
      .select()
      .from(workflowTriggersTable)
      .where(
        and(
          eq(workflowTriggersTable.id, id),
          eq(workflowTriggersTable.userId, req.userId!),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Trigger not found" });
      return;
    }

    const patch: Partial<typeof workflowTriggersTable.$inferInsert> = {
      updatedAt: new Date(),
    };
    if (typeof body.name === "string") patch.name = body.name;
    if (typeof body.enabled === "boolean") patch.enabled = body.enabled;
    if (typeof body.defaultInput === "string")
      patch.defaultInput = body.defaultInput;
    if (typeof body.cronExpression === "string") {
      if (!isValidCron(body.cronExpression)) {
        res.status(400).json({ error: "Invalid cron expression" });
        return;
      }
      patch.cronExpression = body.cronExpression;
    }

    const [updated] = await db
      .update(workflowTriggersTable)
      .set(patch)
      .where(eq(workflowTriggersTable.id, id))
      .returning();

    // Re-register cron tasks so changes (enabled toggle, expression edit) take
    // effect immediately without a server restart.
    unscheduleTrigger(id);
    if (updated.kind === "cron" && updated.enabled) {
      scheduleTrigger(updated);
    }

    res.json(updated);
  },
);

router.delete(
  "/triggers/:id",
  requireAuth,
  async (req, res): Promise<void> => {
    const id = String(req.params.id);
    const [existing] = await db
      .select()
      .from(workflowTriggersTable)
      .where(
        and(
          eq(workflowTriggersTable.id, id),
          eq(workflowTriggersTable.userId, req.userId!),
        ),
      );
    if (!existing) {
      res.status(404).json({ error: "Trigger not found" });
      return;
    }
    unscheduleTrigger(id);
    await db.delete(workflowTriggersTable).where(eq(workflowTriggersTable.id, id));
    res.status(204).end();
  },
);

export default router;
