import { getTemplate, SAMPLE_TEMPLATE_SLUG, createWorkflowFromTemplate } from "./templates";
import { logger } from "./logger";

/** Gives a brand-new account the sample workflow so there is something to run. */
export async function seedSampleWorkflow(userId: string): Promise<void> {
  const tmpl = getTemplate(SAMPLE_TEMPLATE_SLUG);
  if (!tmpl) return;
  try {
    await createWorkflowFromTemplate(userId, tmpl);
  } catch (err) {
    // A missing sample is an inconvenience, not a reason to refuse sign-in.
    logger.error({ err, userId }, "Could not seed the sample workflow");
  }
}
