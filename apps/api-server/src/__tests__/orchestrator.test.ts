import { describe, expect, it } from "vitest";
import { demoOrchestratorStep, priceFor, type ChatMessage, type ToolDef } from "../lib/ai";
import { makeUsageSink, type UsageTotals } from "../lib/executor";

const tool = (name: string): ToolDef => ({
  type: "function",
  function: { name, description: name, parameters: { type: "object", properties: {} } },
});

const TOOLS = [tool("tool_Find_sources"), tool("agent_Writer"), tool("agent_Fact_checker")];

function afterCalls(outputs: Array<[string, string]>): ChatMessage[] {
  const messages: ChatMessage[] = [
    { role: "system", content: "You are the research lead." },
    { role: "user", content: "Heat pumps in cold climates" },
  ];
  outputs.forEach(([name, output], i) => {
    const id = `call_${i}`;
    messages.push({
      role: "assistant",
      content: null,
      tool_calls: [{ id, type: "function", function: { name, arguments: "{}" } }],
    });
    messages.push({ role: "tool", tool_call_id: id, content: output });
  });
  return messages;
}

describe("orchestrator next-step choice (demo model)", () => {
  it("starts with the first connected child and passes the request through", () => {
    const step = demoOrchestratorStep(afterCalls([]), TOOLS, true);
    expect(step.toolCalls).toHaveLength(1);
    expect(step.toolCalls[0].function.name).toBe("tool_Find_sources");
    expect(JSON.parse(step.toolCalls[0].function.arguments)).toEqual({ input: "Heat pumps in cold climates" });
  });

  it("moves to the next child that has not been called, carrying the latest result", () => {
    const step = demoOrchestratorStep(afterCalls([["tool_Find_sources", "three sources"]]), TOOLS, true);
    expect(step.toolCalls[0].function.name).toBe("agent_Writer");
    const { input } = JSON.parse(step.toolCalls[0].function.arguments) as { input: string };
    expect(input).toContain("Heat pumps in cold climates");
    expect(input).toContain("Work so far:\nthree sources");
  });

  it("answers with the writer's draft and the checker's verdict once every child has been called", () => {
    const step = demoOrchestratorStep(
      afterCalls([
        ["tool_Find_sources", "three sources"],
        ["agent_Writer", "Draft brief"],
        ["agent_Fact_checker", "Checked 4 claims against the notes.\n- All are supported."],
      ]),
      TOOLS,
      true,
    );
    expect(step.toolCalls).toHaveLength(0);
    expect(step.content).toBe("Draft brief\n\nReview: Checked 4 claims against the notes.");
  });

  it("answers straight away on the last round, when tools are switched off", () => {
    const step = demoOrchestratorStep(afterCalls([["tool_Find_sources", "three sources"]]), TOOLS, false);
    expect(step.toolCalls).toHaveLength(0);
    expect(step.content).toBeTruthy();
  });
});

describe("token and cost totals", () => {
  it("prices known models per million tokens and falls back for unknown ones", () => {
    expect(priceFor("gpt-5-mini", 1_000_000, 0)).toBeCloseTo(0.25);
    expect(priceFor("gpt-5-mini", 0, 1_000_000)).toBeCloseTo(2);
    expect(priceFor("gpt-5", 2000, 1000)).toBeCloseTo((2000 * 1.25 + 1000 * 10) / 1_000_000);
    expect(priceFor("some-new-model", 1_000_000, 1_000_000)).toBeCloseTo(2);
  });

  it("adds every call to the running totals and publishes a snapshot each time", async () => {
    const totals: UsageTotals = { inputTokens: 0, outputTokens: 0, costUsd: 0 };
    const published: UsageTotals[] = [];
    const sink = makeUsageSink(totals, async (t) => {
      published.push(t);
    });
    await sink({ model: "gpt-5-mini", inputTokens: 100, outputTokens: 20, costUsd: 0.001 });
    await sink({ model: "gpt-5-mini", inputTokens: 50, outputTokens: 30, costUsd: 0.002 });
    expect(totals).toEqual({ inputTokens: 150, outputTokens: 50, costUsd: 0.003 });
    expect(published).toEqual([
      { inputTokens: 100, outputTokens: 20, costUsd: 0.001 },
      { inputTokens: 150, outputTokens: 50, costUsd: 0.003 },
    ]);
    // Snapshots are copies, so later calls cannot rewrite what was sent.
    expect(published[0]).not.toBe(totals);
  });
});
