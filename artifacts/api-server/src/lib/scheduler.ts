import cron, { type ScheduledTask } from "node-cron";
import { and, eq } from "drizzle-orm";
import {
  db,
  workflowTriggersTable,
  workflowsTable,
  type WorkflowTrigger,
} from "@workspace/db";
import { startRun } from "./runStarter";
import { logger } from "./logger";

/**
 * In-process cron scheduler. Single-process is fine for current scale; if/when
 * we go horizontal we'll move this to a dedicated worker with leader-election
 * (BullMQ or pg_cron). Keeping it embedded keeps deploys to one container.
 */
const tasks = new Map<string, ScheduledTask>();

export function isValidCron(expr: string): boolean {
  return cron.validate(expr);
}

async function fireCronTrigger(triggerId: string): Promise<void> {
  const [trig] = await db
    .select()
    .from(workflowTriggersTable)
    .where(eq(workflowTriggersTable.id, triggerId));
  if (!trig || !trig.enabled || trig.kind !== "cron") return;

  const [workflow] = await db
    .select()
    .from(workflowsTable)
    .where(
      and(
        eq(workflowsTable.id, trig.workflowId),
        eq(workflowsTable.userId, trig.userId),
      ),
    );
  if (!workflow) {
    logger.warn({ triggerId }, "Cron trigger workflow missing — unscheduling");
    unscheduleTrigger(triggerId);
    return;
  }

  // Cron always runs against the published snapshot. If the workflow has
  // never been published, startRun returns a 409 and we log it — the trigger
  // stays scheduled so future fires after a publish work.
  const result = await startRun({
    workflow,
    userId: trig.userId,
    input: trig.defaultInput,
    triggeredBy: "cron",
    triggerId: trig.id,
    version: "published",
  });

  if (!result.ok) {
    logger.warn(
      { triggerId, status: result.status, error: result.error, details: result.details },
      "Cron trigger fired but workflow rejected",
    );
    return;
  }

  await db
    .update(workflowTriggersTable)
    .set({ lastFiredAt: new Date(), lastRunId: result.run.id })
    .where(eq(workflowTriggersTable.id, triggerId));
}

export function scheduleTrigger(trig: WorkflowTrigger): void {
  if (trig.kind !== "cron" || !trig.enabled || !trig.cronExpression) return;
  if (!isValidCron(trig.cronExpression)) {
    logger.warn(
      { triggerId: trig.id, expr: trig.cronExpression },
      "Invalid cron expression — skipping schedule",
    );
    return;
  }
  unscheduleTrigger(trig.id);
  const task = cron.schedule(
    trig.cronExpression,
    () => {
      fireCronTrigger(trig.id).catch((err) => {
        logger.error({ err, triggerId: trig.id }, "Cron fire crashed");
      });
    },
    { timezone: "UTC" },
  );
  tasks.set(trig.id, task);
}

export function unscheduleTrigger(triggerId: string): void {
  const existing = tasks.get(triggerId);
  if (existing) {
    existing.stop();
    tasks.delete(triggerId);
  }
}

/**
 * On boot, register every enabled cron trigger across all users. Called once
 * from app bootstrap. Safe to re-run — re-registers idempotently.
 */
export async function bootScheduler(): Promise<void> {
  const rows = await db
    .select()
    .from(workflowTriggersTable)
    .where(
      and(
        eq(workflowTriggersTable.kind, "cron"),
        eq(workflowTriggersTable.enabled, true),
      ),
    );
  for (const row of rows) scheduleTrigger(row);
  logger.info({ count: rows.length }, "Cron scheduler booted");
}
