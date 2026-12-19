import { loadRunEvents } from "../lib/executor";

type RunEventRow = Awaited<ReturnType<typeof loadRunEvents>>[number];

/** Waits until the executor has written the run's last event. */
export async function waitForRunEnd(runId: string, timeoutMs = 15_000): Promise<RunEventRow[]> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const events = await loadRunEvents(runId);
    if (events.some((e) => e.type === "run.finished" || e.type === "run.failed")) return events;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Run ${runId} did not finish within ${timeoutMs} ms`);
}
