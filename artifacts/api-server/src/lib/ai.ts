// AI provider wrapper. Uses live OpenAI when configured; otherwise (or when
// AGENTFORGE_MOCK_AI=1) returns deterministic mock responses so the full
// UI/executor/replay flow is exercisable without a real key.

import { openai, isOpenAIConfigured } from "@workspace/integrations-openai-ai-server";
import { logger } from "./logger";

export type ToolCall = {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
};

type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ToolCall[];
  tool_call_id?: string;
  name?: string;
};

type ToolDef = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export const aiMockMode: boolean =
  process.env.AGENTFORGE_MOCK_AI === "1" || !isOpenAIConfigured;

// ---------- Usage / pricing ----------------------------------------------

export interface TokenUsage {
  model: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
}

/**
 * USD per 1M tokens. Numbers are best-effort published rates as of 2026Q2;
 * adjust as the provider price sheet moves. Unknown models fall back to a
 * conservative middle-of-the-road rate so we never silently report $0.
 */
const PRICING: Record<string, { in: number; out: number }> = {
  "gpt-4o-mini": { in: 0.15, out: 0.60 },
  "gpt-4o": { in: 2.50, out: 10.00 },
  "gpt-4.1": { in: 2.00, out: 8.00 },
  "gpt-4.1-mini": { in: 0.40, out: 1.60 },
  "gpt-4.1-nano": { in: 0.10, out: 0.40 },
  "gpt-5": { in: 1.25, out: 10.00 },
  "gpt-5-mini": { in: 0.25, out: 2.00 },
  "gpt-5-nano": { in: 0.05, out: 0.40 },
  "o3-mini": { in: 1.10, out: 4.40 },
};
const FALLBACK_PRICE = { in: 0.50, out: 1.50 };

export function priceFor(model: string, inputTokens: number, outputTokens: number): number {
  const p = PRICING[model] ?? FALLBACK_PRICE;
  return ((inputTokens * p.in) + (outputTokens * p.out)) / 1_000_000;
}

/**
 * Rough offline approximation: ~4 chars per token is the common heuristic
 * for English. Used in mock mode so the dashboard isn't always $0, and as a
 * fallback when the live API doesn't return usage (some streaming reasoners).
 */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export type UsageSink = (u: TokenUsage) => void;

if (aiMockMode) {
  logger.warn(
    {
      reason:
        process.env.AGENTFORGE_MOCK_AI === "1"
          ? "AGENTFORGE_MOCK_AI=1"
          : "OpenAI client not configured",
    },
    "AI executor running in MOCK mode — replace with real OpenAI key to switch to live inference.",
  );
}

// ---------- Mock generators ----------------------------------------------

function summariseInput(input: string, maxWords = 20): string {
  const words = input.trim().split(/\s+/).filter(Boolean).slice(0, maxWords);
  return words.join(" ");
}

function mockReplyFor(systemPrompt: string, userInput: string): string {
  const role =
    /orchestrat/i.test(systemPrompt) ? "orchestrator" :
    /research/i.test(systemPrompt) ? "researcher" :
    /writ/i.test(systemPrompt) ? "writer" :
    /code|engineer|develop/i.test(systemPrompt) ? "engineer" :
    /summari[sz]/i.test(systemPrompt) ? "summariser" :
    "assistant";
  const gist = summariseInput(userInput) || "the request";
  return [
    `[mock-${role}] Acknowledged: "${gist}".`,
    "",
    "Here is a deterministic placeholder response generated without calling OpenAI.",
    "Plug in a real AI_INTEGRATIONS_OPENAI_API_KEY (and unset AGENTFORGE_MOCK_AI)",
    "to replace this with live inference. The surrounding workflow — streaming,",
    "edge animation, persistence, replay — is fully exercised by this mock path.",
  ].join("\n");
}

async function* tokenizeMock(text: string, chunkSize = 6): AsyncIterable<string> {
  const words = text.split(/(\s+)/);
  let buffer = "";
  for (const w of words) {
    buffer += w;
    if (buffer.length >= chunkSize) {
      // simulate streaming latency without slowing tests down too much
      await new Promise((r) => setTimeout(r, 8));
      yield buffer;
      buffer = "";
    }
  }
  if (buffer) {
    await new Promise((r) => setTimeout(r, 8));
    yield buffer;
  }
}

// ---------- Public API ---------------------------------------------------

export interface ChatStreamOpts {
  model: string;
  messages: ChatMessage[];
  maxCompletionTokens?: number;
  onUsage?: UsageSink;
}

function reportUsage(
  onUsage: UsageSink | undefined,
  model: string,
  inputTokens: number,
  outputTokens: number,
): void {
  if (!onUsage) return;
  onUsage({
    model,
    inputTokens,
    outputTokens,
    costUsd: priceFor(model, inputTokens, outputTokens),
  });
}

function estimateMessagesTokens(messages: ChatMessage[]): number {
  let total = 0;
  for (const m of messages) {
    if (typeof m.content === "string") total += estimateTokens(m.content);
    if (m.tool_calls) {
      for (const tc of m.tool_calls) {
        total += estimateTokens(tc.function?.arguments ?? "");
      }
    }
  }
  return total;
}

/**
 * Streams a chat completion. Yields raw text deltas.
 * Falls back to mock if the live call fails or mock mode is active.
 */
export async function* chatStream(
  opts: ChatStreamOpts,
): AsyncIterable<string> {
  const useMock = aiMockMode;
  if (!useMock) {
    try {
      const stream = await openai.chat.completions.create({
        model: opts.model,
        max_completion_tokens: opts.maxCompletionTokens ?? 8192,
        messages: opts.messages as Parameters<
          typeof openai.chat.completions.create
        >[0]["messages"],
        stream: true,
        // Ask OpenAI to send a terminal usage chunk; harmless if unsupported.
        stream_options: { include_usage: true },
      });
      let any = false;
      let streamedText = "";
      let usageIn = 0;
      let usageOut = 0;
      for await (const chunk of stream) {
        const delta = chunk.choices[0]?.delta?.content;
        if (delta) {
          any = true;
          streamedText += delta;
          yield delta;
        }
        const u = (chunk as { usage?: { prompt_tokens?: number; completion_tokens?: number } }).usage;
        if (u) {
          usageIn = u.prompt_tokens ?? usageIn;
          usageOut = u.completion_tokens ?? usageOut;
        }
      }
      if (any) {
        reportUsage(
          opts.onUsage,
          opts.model,
          usageIn || estimateMessagesTokens(opts.messages),
          usageOut || estimateTokens(streamedText),
        );
        return;
      }
      // Empty stream — bill the prompt we sent (the provider charged us for
      // it even if no deltas came back) before retrying without streaming.
      reportUsage(
        opts.onUsage,
        opts.model,
        usageIn || estimateMessagesTokens(opts.messages),
        usageOut || 0,
      );
      // Fallback to non-stream if empty (handles reasoning models that don't stream content).
      const completion = await openai.chat.completions.create({
        model: opts.model,
        max_completion_tokens: opts.maxCompletionTokens ?? 8192,
        messages: opts.messages as Parameters<
          typeof openai.chat.completions.create
        >[0]["messages"],
      });
      const text = completion.choices[0]?.message?.content ?? "";
      reportUsage(
        opts.onUsage,
        opts.model,
        completion.usage?.prompt_tokens ?? estimateMessagesTokens(opts.messages),
        completion.usage?.completion_tokens ?? estimateTokens(text),
      );
      if (text) yield text;
      return;
    } catch (err) {
      logger.warn(
        { err, model: opts.model },
        "Live OpenAI stream failed — falling back to mock response",
      );
      // fall through to mock
    }
  }

  const sys =
    opts.messages.find((m) => m.role === "system")?.content ?? "";
  const user =
    [...opts.messages].reverse().find((m) => m.role === "user")?.content ?? "";
  const reply = mockReplyFor(
    typeof sys === "string" ? sys : "",
    typeof user === "string" ? user : "",
  );
  let streamed = "";
  for await (const piece of tokenizeMock(reply)) {
    streamed += piece;
    yield piece;
  }
  reportUsage(
    opts.onUsage,
    opts.model,
    estimateMessagesTokens(opts.messages),
    estimateTokens(streamed),
  );
}

export interface ChatCompleteOpts {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDef[];
  toolChoice?: "auto" | "none" | "required";
  maxCompletionTokens?: number;
  responseFormat?: "json_object" | "text";
  onUsage?: UsageSink;
}

export interface ChatCompleteResult {
  content: string | null;
  toolCalls: ToolCall[];
}

// Non-streaming chat completion with optional tool calling. Used by the
// orchestrator routing loop and the agent-import LLM extractor.
export async function chatComplete(
  opts: ChatCompleteOpts,
): Promise<ChatCompleteResult> {
  const useMock = aiMockMode;
  if (!useMock) {
    try {
      const completion = await openai.chat.completions.create({
        model: opts.model,
        max_completion_tokens: opts.maxCompletionTokens ?? 4096,
        messages: opts.messages as Parameters<
          typeof openai.chat.completions.create
        >[0]["messages"],
        ...(opts.tools ? { tools: opts.tools } : {}),
        ...(opts.toolChoice ? { tool_choice: opts.toolChoice } : {}),
        ...(opts.responseFormat
          ? { response_format: { type: opts.responseFormat } }
          : {}),
      });
      const choice = completion.choices[0]?.message;
      const calls = (choice?.tool_calls ?? []).filter(
        (tc): tc is ToolCall => tc.type === "function",
      );
      const result: ChatCompleteResult = {
        content: choice?.content ?? null,
        toolCalls: calls.map((tc) => ({
          id: tc.id,
          type: "function",
          function: { name: tc.function.name, arguments: tc.function.arguments },
        })),
      };
      const outputText =
        (result.content ?? "") +
        result.toolCalls.map((tc) => tc.function.arguments ?? "").join("");
      reportUsage(
        opts.onUsage,
        opts.model,
        completion.usage?.prompt_tokens ?? estimateMessagesTokens(opts.messages),
        completion.usage?.completion_tokens ?? estimateTokens(outputText),
      );
      return result;
    } catch (err) {
      logger.warn(
        { err, model: opts.model },
        "Live OpenAI completion failed — falling back to mock response",
      );
      // fall through to mock
    }
  }

  // ----- Mock branch -----
  const sys =
    opts.messages.find((m) => m.role === "system")?.content ?? "";
  const user =
    [...opts.messages].reverse().find((m) => m.role === "user")?.content ?? "";

  // json_object responses must JSON.parse cleanly downstream.
  if (opts.responseFormat === "json_object") {
    const userStr = typeof user === "string" ? user : "";
    const guessName =
      userStr
        .split(/[.\n]/)[0]
        ?.replace(/^(an?\s+|the\s+)/i, "")
        .slice(0, 40)
        .trim() || "Imported Agent";
    const json = JSON.stringify({
      name: guessName.charAt(0).toUpperCase() + guessName.slice(1),
      description: "Mock-imported agent (real LLM extraction unavailable).",
      role: "worker",
      systemPrompt: userStr.slice(0, 500),
      model: "gpt-5-mini",
      tools: [],
      knowledge: "",
    });
    reportUsage(
      opts.onUsage,
      opts.model,
      estimateMessagesTokens(opts.messages),
      estimateTokens(json),
    );
    return { content: json, toolCalls: [] };
  }

  // Cycle through each child tool exactly once across rounds.
  if (opts.tools && opts.tools.length > 0 && opts.toolChoice !== "none") {
    const calledNames = new Set<string>();
    for (const m of opts.messages) {
      if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
        for (const tc of m.tool_calls) {
          if (tc?.function?.name) calledNames.add(tc.function.name);
        }
      }
    }
    const next = opts.tools.find((t) => !calledNames.has(t.function.name));
    if (next) {
      const userStr = typeof user === "string" ? user : "";
      const idx = calledNames.size + 1;
      const args = JSON.stringify({
        input: summariseInput(userStr, 30) || "Process this request.",
      });
      reportUsage(
        opts.onUsage,
        opts.model,
        estimateMessagesTokens(opts.messages),
        estimateTokens(args),
      );
      return {
        content: null,
        toolCalls: [
          {
            id: `mock_call_${idx}_${next.function.name}`,
            type: "function",
            function: {
              name: next.function.name,
              arguments: args,
            },
          },
        ],
      };
    }
  }

  const finalText = mockReplyFor(
    typeof sys === "string" ? sys : "",
    typeof user === "string" ? user : "",
  );
  reportUsage(
    opts.onUsage,
    opts.model,
    estimateMessagesTokens(opts.messages),
    estimateTokens(finalText),
  );
  return { content: finalText, toolCalls: [] };
}
