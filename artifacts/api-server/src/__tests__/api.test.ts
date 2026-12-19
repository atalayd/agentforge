import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrateDatabase } from "@workspace/db";
import { setDemoDelayScale } from "../lib/ai";
import { loadRunEvents } from "../lib/executor";
import app from "../app";
import { waitForRunEnd } from "./helpers";

let server: Server;
let base = "";

async function call<T>(method: string, path: string, body?: unknown): Promise<{ status: number; json: T }> {
  const res = await fetch(`${base}/api${path}`, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, json: (text ? JSON.parse(text) : null) as T };
}

type Run = { id: string; status: string; input: string; forkedFromRunId?: string | null };
type DiffNode = { nodeId: string; label: string; changed: boolean; a: { status: string }; b: { status: string } };

beforeAll(async () => {
  setDemoDelayScale(0);
  await migrateDatabase();
  server = app.listen(0);
  await new Promise<void>((r) => server.once("listening", () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});

describe("local single-user mode", () => {
  it("reports demo mode, local sign-in and the embedded database", async () => {
    const { json } = await call<{ demo: boolean; auth: string; database: string }>("GET", "/status");
    expect(json).toEqual({ demo: true, auth: "local", database: "embedded" });
  });

  it("signs everyone in as the local user and gives them the sample workflow", async () => {
    const me = await call<{ id: string; email: string | null; isAdmin: boolean }>("GET", "/me");
    expect(me.status).toBe(200);
    expect(me.json).toMatchObject({ id: "local-user", email: null, isAdmin: true });
    const workflows = await call<Array<{ name: string }>>("GET", "/workflows");
    expect(workflows.json.map((w) => w.name)).toEqual(["Research brief"]);
  });

  it("lists the local user on the admin page with their counts", async () => {
    const res = await call<Array<{ id: string; agentCount: number; workflowCount: number; runCount: number }>>(
      "GET",
      "/admin/users?limit=100",
    );
    expect(res.status).toBe(200);
    expect(res.json).toHaveLength(1);
    expect(res.json[0]).toMatchObject({ id: "local-user", workflowCount: 1 });
    expect(res.json[0].agentCount).toBeGreaterThan(0);
    for (const path of ["/admin/stats", "/admin/runs", "/admin/audit", "/admin/invites"]) {
      expect((await call("GET", path)).status, path).toBe(200);
    }
  });
});

describe("missing things", () => {
  it("answers 404 in JSON for ids that are not uuids, unknown uuids and unknown paths", async () => {
    for (const path of [
      "/workflows/does-not-exist",
      "/workflows/00000000-0000-4000-8000-000000000000",
      "/runs/not-a-run",
      "/no-such-endpoint",
    ]) {
      const res = await call<{ error: string }>("GET", path);
      expect(res.status, path).toBe(404);
      expect(typeof res.json.error, path).toBe("string");
    }
  });
});

describe("saving a graph", () => {
  it("drops the canvas's selection and size state, so versions only show real edits", async () => {
    type Graph = { nodes: Array<Record<string, unknown>>; edges: Array<Record<string, unknown>> };
    const created = await call<{ id: string }>("POST", "/workflows", { name: "UI state check" });
    const input = { id: "input", type: "input", position: { x: 0, y: 0 }, data: { label: "Topic" } };
    const output = { id: "output", type: "output", position: { x: 300, y: 0 }, data: { label: "Answer" } };
    const edge = { id: "e1", source: "input", target: "output", markerEnd: { type: "arrowclosed" } };
    const graph = {
      nodes: [{ ...input, selected: true, dragging: false, measured: { width: 200, height: 80 } }, output],
      edges: [{ ...edge, selected: true }],
    };
    const saved = await call<{ graph: Graph }>("PATCH", `/workflows/${created.json.id}`, { graph });
    expect(saved.status).toBe(200);
    expect(saved.json.graph).toEqual({ nodes: [input, output], edges: [edge] });

    const published = await call<{ graph: Graph }>("POST", `/workflows/${created.json.id}/publish`);
    expect(published.status).toBe(201);
    expect(published.json.graph).toEqual({ nodes: [input, output], edges: [edge] });

    // The compare tests below expect the sample workflow to be the only one.
    expect((await call("DELETE", `/workflows/${created.json.id}`)).status).toBeLessThan(300);
  });
});

describe("replay and compare", () => {
  it("re-runs a past run with the same input and compares the two", async () => {
    const [wf] = (await call<Array<{ id: string }>>("GET", "/workflows")).json;
    const first = await call<Run>("POST", `/workflows/${wf.id}/runs`, { input: "Night trains in Europe" });
    expect(first.status).toBe(201);
    await waitForRunEnd(first.json.id);

    const again = await call<Run>("POST", `/runs/${first.json.id}/fork`);
    expect(again.status).toBe(201);
    expect(again.json.input).toBe("Night trains in Europe");
    expect(again.json.forkedFromRunId).toBe(first.json.id);
    await waitForRunEnd(again.json.id);
    // The audit row is written after the response, so give it a moment.
    await new Promise((r) => setTimeout(r, 50));
    const audit = await call<Array<{ action: string; resourceId: string | null }>>("GET", "/me/audit");
    expect(audit.json.some((a) => a.action === "run.start" && a.resourceId === again.json.id)).toBe(true);

    const same = await call<{ nodes: DiffNode[] }>("GET", `/workflows/${wf.id}/runs/${first.json.id}/diff/${again.json.id}`);
    expect(same.status).toBe(200);
    expect(same.json.nodes.length).toBe(7);
    // The demo model is deterministic, so the same input gives the same steps.
    expect(same.json.nodes.filter((n) => n.changed)).toEqual([]);
    expect(same.json.nodes.every((n) => n.a.status === "finished" && n.b.status === "finished")).toBe(true);

    const other = await call<Run>("POST", `/runs/${first.json.id}/fork`, { input: "Night buses in Europe" });
    await waitForRunEnd(other.json.id);
    const diff = await call<{ nodes: DiffNode[] }>("GET", `/workflows/${wf.id}/runs/${first.json.id}/diff/${other.json.id}`);
    const changed = diff.json.nodes.filter((n) => n.changed).map((n) => n.label);
    expect(changed).toContain("Topic");
    expect(changed).toContain("Writer");
  });

  it("will not compare a run with itself", async () => {
    const [wf] = (await call<Array<{ id: string }>>("GET", "/workflows")).json;
    const runs = await call<Run[]>("GET", `/workflows/${wf.id}/runs`);
    const id = runs.json[0].id;
    const res = await call<{ error: string }>("GET", `/workflows/${wf.id}/runs/${id}/diff/${id}`);
    expect(res.status).toBe(400);
  });

  it("shows the cut-off steps of a stopped run as stopped, not running", async () => {
    const [wf] = (await call<Array<{ id: string }>>("GET", "/workflows")).json;
    const done = await call<Run>("POST", `/workflows/${wf.id}/runs`, { input: "Night trains in Europe" });
    await waitForRunEnd(done.json.id);

    setDemoDelayScale(0.2);
    const stopped = await call<Run>("POST", `/workflows/${wf.id}/runs`, { input: "Night trains in Europe" });
    // Stop while the researcher is writing, as the Stop button would.
    const deadline = Date.now() + 10_000;
    while (!(await loadRunEvents(stopped.json.id)).some((e) => e.type === "token" && e.nodeId === "researcher")) {
      if (Date.now() > deadline) throw new Error("researcher never started");
      await new Promise((r) => setTimeout(r, 10));
    }
    expect((await call("POST", `/runs/${stopped.json.id}/cancel`)).status).toBe(200);
    setDemoDelayScale(0);

    const diff = await call<{ nodes: DiffNode[] }>("GET", `/workflows/${wf.id}/runs/${stopped.json.id}/diff/${done.json.id}`);
    expect(diff.status).toBe(200);
    const status = Object.fromEntries(diff.json.nodes.map((n) => [n.nodeId, n.a.status]));
    expect(status).toMatchObject({ input: "finished", lead: "stopped", researcher: "stopped", writer: "idle", output: "idle" });
    expect(Object.values(status)).not.toContain("running");
  });
});
