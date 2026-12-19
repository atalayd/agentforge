// Model calls. With OPENAI_API_KEY set this talks to OpenAI (or the endpoint
// in OPENAI_BASE_URL). Without a key, or with AGENTFORGE_DEMO=1, it runs in
// demo mode: sample replies from ./demo with realistic timing and token
// counts, so every screen works without an account anywhere.

import { openai, isOpenAIConfigured } from "@workspace/integrations-openai-ai-server";
import { logger } from "./logger";
import {
  demoLatencyMs,
  demoOrchestratorAnswer,
  demoReply,
  demoRoleFor,
  topicOf,
} from "./demo";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};

export type ToolDef = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export const demoMode: boolean = process.env.AGENTFORGE_DEMO === "1" || !isOpenAIConfigured;

// ---------- Usage / pricing ----------------------------------------------

export type TokenUsage = {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
};

/**
 * USD per 1M tokens, from the provider's published price sheet. Unknown
 * models fall back to a middle rate so a run never reports $0 by accident.
 */
const PRICING: Record<string, { in: number; out: number }> = {
  "gpt-4o-mini": { in: 0.15, out: 0.6 },
  "gpt-4o": { in: 2.5, out: 10.0 },
  "gpt-4.1": { in: 2.0, out: 8.0 },
  "gpt-4.1-mini": { in: 0.4, out: 1.6 },
  "gpt-4.1-nano": { in: 0.1, out: 0.4 },
  "gpt-5": { in: 1.25, out: 10.0 },
  "gpt-5-mini": { in: 0.25, out: 2.0 },
  "gpt-5-nano": { in: 0.05, out: 0.4 },
  "o3-mini": { in: 1.1, out: 4.4 },
};
const FALLBACK_PRICE = { in: 0.5, out: 1.5 };

export function priceFor(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICING[model] ?? FALLBACK_PRICE;
  return (inputTokens * p.in + outputTokens * p.out) / 1_000_000;
}

/** About four characters per token for English text. */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export type UsageSink = (u: TokenUsage) => void | Promise<void>;

async function reportUsage(
  onUsage: UsageSink | undefined,
  model: string,
  inputTokens: number,
  outputTokens: number,
): Promise<void> {
  await onUsage?.({ model, inputTokens, outputTokens, costUsd: priceFor(model, inputTokens, outputTokens) });
}

function estimateMessagesTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const m of messages) {
    if (typeof m.content === "string") total += estimateTokens(m.content);
    for (const tc of m.tool_calls ?? []) total += estimateTokens(tc.function.arguments);
  }
  return total;
}

// ---------- Demo timing --------------------------------------------------

// Tests set this to 0 so a full workflow runs in milliseconds.
let demoDelayScale = 1;
export function setDemoDelayScale(scale: number): void {
  demoDelayScale = scale;
}

/** A pause that shrinks with the demo delay scale. */
export function demoPause(ms: number): Promise<void> {
  const scaled = ms * demoDelayScale;
  return scaled > 0 ? new Promise((r) => setTimeout(r, scaled)) : Promise.resolve();
}
const sleep = demoPause;

/** Streams text a few words at a time, roughly the pace of a fast model. */
async function* streamDemoText(text: string): AsyncIterable<string> {
  const pieces = text.split(/(\s+)/);
  let buffer = "";
  let words = 0;
  for (const piece of pieces) {
    buffer += piece;
    if (/\S/.test(piece)) words++;
    if (words >= 2) {
      await sleep(28 + (buffer.length % 5) * 6);
      yield buffer;
      buffer = "";
      words = 0;
    }
  }
  if (buffer) {
    await sleep(30);
    yield buffer;
  }
}

function lastUserText(messages: ChatMessage[]): string {
  const m = [...messages].reverse().find((x) => x.role === "user");
  return typeof m?.content === "string" ? m.content : "";
}

function systemText(messages: ChatMessage[]): string {
  const m = messages.find((x) => x.role === "system");
  return typeof m?.content === "string" ? m.content : "";
}

// ---------- Public API ---------------------------------------------------

export type ChatStreamOpts = {
  model: string;
  messages: ChatMessage[];
  maxCompletionTokens?: number;
  onUsage?: UsageSink;
  /** Aborts the model call when the run is stopped. */
  signal?: AbortSignal;
};

/** Streams a chat completion and yields text deltas. */
export async function* chatStream(opts: ChatStreamOpts): AsyncIterable<string> {
  if (demoMode) {
    const user = lastUserText(opts.messages);
    const reply = demoReply(demoRoleFor(systemText(opts.messages)), user);
    await sleep(demoLatencyMs(user, 350));
    let streamed = "";
    for await (const piece of streamDemoText(reply)) {
      if (opts.signal?.aborted) break;
      streamed += piece;
      yield piece;
    }
    await reportUsage(opts.onUsage, opts.model, estimateMessagesTokens(opts.messages), estimateTokens(streamed));
    return;
  }

  const messages = opts.messages as Parameters<typeof openai.chat.completions.create>[0]["messages"];
  const stream = await openai.chat.completions.create(
    {
      model: opts.model,
      max_completion_tokens: opts.maxCompletionTokens ?? 8192,
      messages,
      stream: true,
      stream_options: { include_usage: true },
    },
    { signal: opts.signal },
  );
  let streamedText = "";
  let usageIn = 0;
  let usageOut = 0;
  for await (const chunk of stream) {
    const delta = chunk.choices[0]?.delta?.content;
    if (delta) {
      streamedText += delta;
      yield delta;
    }
    if (chunk.usage) {
      usageIn = chunk.usage.prompt_tokens ?? usageIn;
      usageOut = chunk.usage.completion_tokens ?? usageOut;
    }
  }
  await reportUsage(
    opts.onUsage,
    opts.model,
    usageIn || estimateMessagesTokens(opts.messages),
    usageOut || estimateTokens(streamedText),
  );
  if (streamedText) return;

  // Some reasoning models return nothing when streamed; ask once more without streaming.
  const completion = await openai.chat.completions.create(
    {
      model: opts.model,
      max_completion_tokens: opts.maxCompletionTokens ?? 8192,
      messages,
    },
    { signal: opts.signal },
  );
  const text = completion.choices[0]?.message?.content ?? "";
  await reportUsage(
    opts.onUsage,
    opts.model,
    completion.usage?.prompt_tokens ?? estimateMessagesTokens(opts.messages),
    completion.usage?.completion_tokens ?? estimateTokens(text),
  );
  if (text) yield text;
}

export type ChatCompleteOpts = {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: "auto" | "none" | "required";
  maxCompletionTokens?: number;
  responseFormat?: "json_object" | "text";
  onUsage?: UsageSink;
  signal?: AbortSignal;
};

export type ChatCompleteResult = {
  content: string | null;
  toolCalls: ToolCall[];
};

/**
 * In demo mode the orchestrator calls each connected child once, in the order
 * the edges were drawn, handing each one the request plus the previous
 * child's output. Then it writes the final answer from what came back.
 */
export function demoOrchestratorStep(messages: ChatMessage[], tools: ToolDef[], allowTools: boolean): ChatCompleteResult {
  const called: string[] = [];
  for (const m of messages) {
    for (const tc of m.tool_calls ?? []) called.push(tc.function.name);
  }
  const request = lastUserText(messages);
  const next = allowTools ? tools.find((t) => !called.includes(t.function.name)) : undefined;
  if (next) {
    const toolReplies = messages.filter((m) => m.role === "tool");
    const previous = toolReplies[toolReplies.length - 1]?.content ?? "";
    const input = previous ? `${request}\n\nWork so far:\n${previous.slice(0, 1500)}` : request;
    return {
      content: null,
      toolCalls: [
        {
          id: `demo_call_${called.length + 1}`,
          type: "function",
          function: { name: next.function.name, arguments: JSON.stringify({ input }) },
        },
      ],
    };
  }
  const outputs = messages
    .filter((m) => m.role === "tool")
    .map((m) => {
      const call = messages
        .flatMap((x) => x.tool_calls ?? [])
        .find((tc) => tc.id === m.tool_call_id);
      return { name: call?.function.name ?? "", output: m.content ?? "" };
    });
  return { content: demoOrchestratorAnswer(outputs), toolCalls: [] };
}

function demoImportedAgent(description: string): string {
  const name = topicOf(description).replace(/^(an?|the)\s+/i, "");
  return JSON.stringify({
    name: name.charAt(0).toUpperCase() + name.slice(1, 40),
    description: description.trim().split(/\n/)[0]?.slice(0, 140) ?? "",
    role: "worker",
    systemPrompt: description.slice(0, 1000),
    model: "gpt-5-mini",
    tools: [],
    knowledge: "",
  });
}

/** Non-streaming completion with optional tool calling (orchestrator routing, agent import, playground). */
export async function chatComplete(opts: ChatCompleteOpts): Promise<ChatCompleteResult> {
  if (demoMode) {
    const user = lastUserText(opts.messages);
    let result: ChatCompleteResult;
    if (opts.responseFormat === "json_object") {
      result = { content: demoImportedAgent(user), toolCalls: [] };
    } else if (opts.tools && opts.tools.length > 0) {
      await sleep(demoLatencyMs(`${user}${opts.messages.length}`, 450));
      result = demoOrchestratorStep(opts.messages, opts.tools, opts.toolChoice !== "none");
    } else {
      await sleep(demoLatencyMs(user, 300));
      result = { content: demoReply(demoRoleFor(systemText(opts.messages)), user), toolCalls: [] };
    }
    const outputText =
      (result.content ?? "") + result.toolCalls.map((tc) => tc.function.arguments).join("");
    await reportUsage(opts.onUsage, opts.model, estimateMessagesTokens(opts.messages), estimateTokens(outputText));
    return result;
  }

  const completion = await openai.chat.completions.create(
    {
      model: opts.model,
      max_completion_tokens: opts.maxCompletionTokens ?? 4096,
      messages: opts.messages as Parameters<typeof openai.chat.completions.create>[0]["messages"],
      ...(opts.tools ? { tools: opts.tools } : {}),
      ...(opts.toolChoice ? { tool_choice: opts.toolChoice } : {}),
      ...(opts.responseFormat ? { response_format: { type: opts.responseFormat } } : {}),
    },
    { signal: opts.signal },
  );
  const choice = completion.choices[0]?.message;
  const toolCalls: ToolCall[] = (choice?.tool_calls ?? []).flatMap((tc) =>
    tc.type === "function"
      ? [{ id: tc.id, type: "function" as const, function: { name: tc.function.name, arguments: tc.function.arguments } }]
      : [],
  );
  const result: ChatCompleteResult = { content: choice?.content ?? null, toolCalls };
  const outputText = (result.content ?? "") + toolCalls.map((tc) => tc.function.arguments).join("");
  await reportUsage(
    opts.onUsage,
    opts.model,
    completion.usage?.prompt_tokens ?? estimateMessagesTokens(opts.messages),
    completion.usage?.completion_tokens ?? estimateTokens(outputText),
  );
  return result;
}

if (demoMode) {
  logger.info(
    { reason: process.env.AGENTFORGE_DEMO === "1" ? "AGENTFORGE_DEMO=1" : "no OPENAI_API_KEY" },
    "Demo mode: agents reply with sample text. Set OPENAI_API_KEY for real model calls.",
  );
}
