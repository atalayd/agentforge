import { beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { db, migrateDatabase, runsTable, usersTable, workflowsTable, type Workflow } from "@workspace/db";
import { setDemoDelayScale } from "../lib/ai";
import { startRun } from "../lib/runStarter";
import { executeWorkflow, loadRunEvents, stopRun } from "../lib/executor";
import { createWorkflowFromTemplate, getTemplate, SAMPLE_TEMPLATE_SLUG } from "../lib/templates";
import { waitForRunEnd } from "./helpers";

const USER = "runs-test-user";
let sample: Workflow;

beforeAll(async () => {
  setDemoDelayScale(0);
  await migrateDatabase();
  await db.insert(usersTable).values({ id: USER, name: "Test user", role: "user" });
  const tmpl = getTemplate(SAMPLE_TEMPLATE_SLUG);
  if (!tmpl) throw new Error("sample template missing");
  sample = await createWorkflowFromTemplate(USER, tmpl);
});

async function runRow(id: string) {
  const [row] = await db.select().from(runsTable).where(eq(runsTable.id, id));
  return row;
}

describe("a run of the sample workflow", () => {
  it("goes from running to succeeded and records each step in order", async () => {
    const started = await startRun({ workflow: sample, userId: USER, input: "Heat pumps in cold climates", triggeredBy: "manual" });
    if (!started.ok) throw new Error(started.error);
    expect(started.run.status).toBe("running");

    const events = await waitForRunEnd(started.run.id);
    const row = await runRow(started.run.id);
    expect(row.status).toBe("succeeded");
    expect(row.output).toContain("Heat pumps in cold climates");
    expect(row.finishedAt).not.toBeNull();

    expect(events[0].type).toBe("run.started");
    expect(events.at(-1)?.type).toBe("run.finished");
    const seqs = events.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));

    const routed = events
      .filter((e) => e.type === "orchestrator.routed")
      .map((e) => (e.data as { toChildLabel: string }).toChildLabel);
    expect(routed).toEqual(["Find sources", "Researcher", "Writer", "Fact checker"]);

    for (const e of events.filter((ev) => ev.type === "node.started")) {
      expect((e.data as { input?: unknown }).input).toEqual(expect.any(String));
    }
    // Each agent step records its model, so the run still shows it after the agent changes.
    const writer = events.find((e) => e.type === "node.started" && e.nodeId === "writer");
    expect((writer?.data as { model?: unknown }).model).toBe("gpt-5-mini");
  });

  it("stores the same token and cost totals the run view counted up to", async () => {
    const started = await startRun({ workflow: sample, userId: USER, input: "Cargo bikes for city deliveries", triggeredBy: "manual" });
    if (!started.ok) throw new Error(started.error);
    const events = await waitForRunEnd(started.run.id);
    const usage = events.filter((e) => e.type === "usage").map((e) => e.data as { inputTokens: number; outputTokens: number; costUsd: number });
    expect(usage.length).toBeGreaterThan(3);
    for (let i = 1; i < usage.length; i++) {
      expect(usage[i].inputTokens).toBeGreaterThanOrEqual(usage[i - 1].inputTokens);
      expect(usage[i].costUsd).toBeGreaterThanOrEqual(usage[i - 1].costUsd);
    }
    const last = usage.at(-1)!;
    const row = await runRow(started.run.id);
    expect(row.inputTokens).toBe(last.inputTokens);
    expect(row.outputTokens).toBe(last.outputTokens);
    expect(Number(row.costUsd)).toBeCloseTo(last.costUsd, 6);
  });

  it("marks the run failed when a step cannot run", async () => {
    const [broken] = await db
      .insert(workflowsTable)
      .values({
        userId: USER,
        name: "Broken",
        graph: {
          nodes: [
            { id: "in", type: "input", position: { x: 0, y: 0 }, data: { label: "In" } },
            { id: "a", type: "agent", position: { x: 200, y: 0 }, data: { label: "Ghost", agentId: "00000000-0000-0000-0000-000000000000" } },
            { id: "out", type: "output", position: { x: 400, y: 0 }, data: { label: "Out" } },
          ],
          edges: [
            { id: "e1", source: "in", target: "a" },
            { id: "e2", source: "a", target: "out" },
          ],
        },
      })
      .returning();
    const started = await startRun({ workflow: broken, userId: USER, input: "anything", triggeredBy: "manual" });
    if (!started.ok) throw new Error(started.error);
    const events = await waitForRunEnd(started.run.id);
    const row = await runRow(started.run.id);
    expect(row.status).toBe("failed");
    expect(row.error).toBeTruthy();
    expect(events.at(-1)?.type).toBe("run.failed");
  });

  it("leaves nodes that no path from the input reaches alone", async () => {
    const [wf] = await db
      .insert(workflowsTable)
      .values({
        userId: USER,
        name: "Stray tool",
        graph: {
          ...sample.graph,
          nodes: [
            ...sample.graph.nodes,
            { id: "stray", type: "tool", position: { x: 0, y: 600 }, data: { label: "Stray search", tool: "web_search", config: {} } },
          ],
        },
      })
      .returning();
    const started = await startRun({ workflow: wf, userId: USER, input: "Heat pumps in cold climates", triggeredBy: "manual" });
    if (!started.ok) throw new Error(started.error);
    const events = await waitForRunEnd(started.run.id);
    expect(events.at(-1)?.type).toBe("run.finished");
    expect(events.filter((e) => e.nodeId === "stray")).toEqual([]);
  });

  it("refuses to start a graph that cannot run", async () => {
    const [noInput] = await db
      .insert(workflowsTable)
      .values({ userId: USER, name: "No input", graph: { nodes: [], edges: [] } })
      .returning();
    const result = await startRun({ workflow: noInput, userId: USER, input: "x", triggeredBy: "manual" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(400);
  });

  it("keeps a stopped run stopped when the executor finishes later", async () => {
    setDemoDelayScale(0.2);
    const started = await startRun({ workflow: sample, userId: USER, input: "Stop me early", triggeredBy: "manual" });
    if (!started.ok) throw new Error(started.error);
    await db.update(runsTable).set({ status: "cancelled", finishedAt: new Date() }).where(eq(runsTable.id, started.run.id));
    await waitForRunEnd(started.run.id);
    setDemoDelayScale(0);
    const row = await runRow(started.run.id);
    expect(row.status).toBe("cancelled");
  });

  it("makes no more steps or calls once the run is stopped", async () => {
    setDemoDelayScale(0.2);
    const [row] = await db
      .insert(runsTable)
      .values({ workflowId: sample.id, userId: USER, status: "running", input: "Stop me early", triggeredBy: "manual" })
      .returning();
    const done = executeWorkflow(row.id, sample, USER, "Stop me early");

    // Stop while the researcher is writing, as the Stop button would.
    const deadline = Date.now() + 10_000;
    while (!(await loadRunEvents(row.id)).some((e) => e.type === "token" && e.nodeId === "researcher")) {
      if (Date.now() > deadline) throw new Error("researcher never started");
      await new Promise((r) => setTimeout(r, 10));
    }
    await db.update(runsTable).set({ status: "cancelled", finishedAt: new Date() }).where(eq(runsTable.id, row.id));
    stopRun(row.id);
    const seenAtStop = (await loadRunEvents(row.id)).length;
    await done;
    setDemoDelayScale(0);

    const events = await loadRunEvents(row.id);
    // At most the event that was being written when Stop landed.
    expect(events.length - seenAtStop).toBeLessThanOrEqual(1);
    const started = events.filter((e) => e.type === "node.started").map((e) => e.nodeId);
    expect(started).toContain("researcher");
    expect(started).not.toContain("writer");
    expect(events.some((e) => e.type === "run.finished" || e.type === "run.failed")).toBe(false);

    const after = await runRow(row.id);
    expect(after.status).toBe("cancelled");
    // The calls made before the stop are counted, and the stored totals are
    // the last ones the run page was sent.
    const lastUsage = events.filter((e) => e.type === "usage").at(-1)?.data as { inputTokens: number; outputTokens: number };
    expect(after.inputTokens).toBeGreaterThan(0);
    expect(after.inputTokens).toBe(lastUsage.inputTokens);
    expect(after.outputTokens).toBe(lastUsage.outputTokens);
  });
});
