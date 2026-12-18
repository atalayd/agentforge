import { logger } from "./logger";
import { loadDecryptedCredential } from "../routes/credentials";

export const SUPPORTED_TOOLS = [
  "http_request",
  "web_search",
  "json_transform",
  "slack_post_message",
] as const;
export type ToolKind = (typeof SUPPORTED_TOOLS)[number];

export const MAX_RESPONSE_BYTES = 1_000_000;
const DEFAULT_TIMEOUT_MS = 15_000;

const PRIVATE_HOST_PATTERNS = [
  /^localhost$/i,
  /^127\./,
  /^0\.0\.0\.0$/,
  /^10\./,
  /^192\.168\./,
  /^169\.254\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^::1$/,
  /^fc/i,
  /^fd/i,
  /^fe80:/i,
  /\.local$/i,
  /\.internal$/i,
];

function isBlockedHost(host: string): boolean {
  const h = host.toLowerCase();
  return PRIVATE_HOST_PATTERNS.some((re) => re.test(h));
}

function assertSafeUrl(rawUrl: string, allowlist?: string[]): URL {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`Only http/https URLs are allowed (got ${u.protocol})`);
  }
  if (isBlockedHost(u.hostname)) {
    throw new Error(`Refusing to call private/internal host: ${u.hostname}`);
  }
  if (allowlist && allowlist.length > 0) {
    const host = u.hostname.toLowerCase();
    const ok = allowlist.some((entry) => {
      const e = entry.toLowerCase().trim();
      if (!e) return false;
      return host === e || host.endsWith("." + e);
    });
    if (!ok) {
      throw new Error(`Host "${u.hostname}" is not in the allowlist`);
    }
  }
  return u;
}

async function fetchWithLimits(
  url: URL,
  init: RequestInit,
  timeoutMs: number,
  maxBytes: number,
): Promise<{ status: number; headers: Record<string, string>; body: string; truncated: boolean }> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url.toString(), { ...init, signal: ac.signal, redirect: "follow" });
    const headers: Record<string, string> = {};
    res.headers.forEach((v, k) => {
      headers[k] = v;
    });

    const reader = res.body?.getReader();
    let received = 0;
    let truncated = false;
    const chunks: Uint8Array[] = [];
    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          received += value.byteLength;
          if (received > maxBytes) {
            truncated = true;
            try {
              await reader.cancel();
            } catch {
              /* ignore */
            }
            break;
          }
          chunks.push(value);
        }
      }
    }
    const buf = Buffer.concat(chunks.map((c) => Buffer.from(c)));
    return { status: res.status, headers, body: buf.toString("utf8"), truncated };
  } finally {
    clearTimeout(timer);
  }
}

function template(str: string, input: string): string {
  return str.replace(/\{\{\s*input\s*\}\}/g, input);
}

interface ToolConfig {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  query?: string;
  path?: string;
  allowedHosts?: string[];
  timeoutMs?: number;
  credentialId?: string;
  message?: string;
  channel?: string;
}

async function runHttpRequest(input: string, config: ToolConfig): Promise<string> {
  const rawUrl = config.url ? template(config.url, input) : input.trim();
  if (!rawUrl) throw new Error("HTTP request needs a URL (set in config or provide as input).");
  const url = assertSafeUrl(rawUrl, config.allowedHosts);
  const method = (config.method || "GET").toUpperCase();
  const headers: Record<string, string> = { "user-agent": "AgentForge/1.0", ...(config.headers ?? {}) };
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = config.body ? template(config.body, input) : input;
  }
  const result = await fetchWithLimits(
    url,
    init,
    config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    MAX_RESPONSE_BYTES,
  );
  if (result.status >= 400) {
    return `HTTP ${result.status}\n${result.body}`;
  }
  return result.truncated ? `${result.body}\n\n[truncated at ${MAX_RESPONSE_BYTES} bytes]` : result.body;
}

interface DDGRelatedTopic {
  Text?: string;
  FirstURL?: string;
  Topics?: DDGRelatedTopic[];
}

async function runWebSearch(input: string, config: ToolConfig): Promise<string> {
  const query = (config.query ? template(config.query, input) : input).trim();
  if (!query) throw new Error("Web search needs a query.");
  const url = new URL("https://api.duckduckgo.com/");
  url.searchParams.set("q", query);
  url.searchParams.set("format", "json");
  url.searchParams.set("no_html", "1");
  url.searchParams.set("no_redirect", "1");
  const result = await fetchWithLimits(
    url,
    { method: "GET", headers: { "user-agent": "AgentForge/1.0" } },
    config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    MAX_RESPONSE_BYTES,
  );
  if (result.status >= 400) {
    throw new Error(`Web search failed with status ${result.status}`);
  }
  let parsed: {
    AbstractText?: string;
    AbstractURL?: string;
    Heading?: string;
    Answer?: string;
    RelatedTopics?: DDGRelatedTopic[];
  };
  try {
    parsed = JSON.parse(result.body);
  } catch {
    return result.body;
  }
  const lines: string[] = [];
  if (parsed.Heading) lines.push(`# ${parsed.Heading}`);
  if (parsed.Answer) lines.push(`Answer: ${parsed.Answer}`);
  if (parsed.AbstractText) {
    lines.push(parsed.AbstractText);
    if (parsed.AbstractURL) lines.push(`Source: ${parsed.AbstractURL}`);
  }
  const topics: DDGRelatedTopic[] = [];
  const collect = (arr?: DDGRelatedTopic[]) => {
    if (!arr) return;
    for (const t of arr) {
      if (t.Text && t.FirstURL) topics.push(t);
      if (t.Topics) collect(t.Topics);
    }
  };
  collect(parsed.RelatedTopics);
  if (topics.length > 0) {
    lines.push("\nResults:");
    for (const t of topics.slice(0, 10)) {
      lines.push(`- ${t.Text} (${t.FirstURL})`);
    }
  }
  if (lines.length === 0) return `No results for "${query}".`;
  return lines.join("\n");
}

function getByPath(obj: unknown, path: string): unknown {
  if (!path) return obj;
  const parts = path.split(".").flatMap((p) => {
    const m = p.match(/^([^[\]]+)((?:\[\d+\])*)$/);
    if (!m) return [p];
    const out: string[] = [m[1]];
    const idx = m[2].matchAll(/\[(\d+)\]/g);
    for (const i of idx) out.push(i[1]);
    return out;
  });
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur == null) return undefined;
    if (Array.isArray(cur)) {
      const i = Number(part);
      if (Number.isNaN(i)) return undefined;
      cur = cur[i];
    } else if (typeof cur === "object") {
      cur = (cur as Record<string, unknown>)[part];
    } else {
      return undefined;
    }
  }
  return cur;
}

async function runJsonTransform(input: string, config: ToolConfig): Promise<string> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(input);
  } catch (err) {
    throw new Error(
      `JSON transform expected JSON input but got: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const value = config.path ? getByPath(parsed, config.path) : parsed;
  if (value === undefined) return "";
  if (typeof value === "string") return value;
  return JSON.stringify(value, null, 2);
}

async function runSlackPostMessage(
  input: string,
  config: ToolConfig,
  userId: string | undefined,
): Promise<string> {
  if (!userId) {
    throw new Error("Slack node requires an authenticated user context.");
  }
  if (!config.credentialId) {
    throw new Error(
      "Slack node needs a credentialId. Add a Slack Webhook credential under Settings, then select it in the inspector.",
    );
  }
  const cred = await loadDecryptedCredential(config.credentialId, userId);
  if (!cred) {
    throw new Error("Slack credential not found (or not owned by this user).");
  }
  if (cred.kind !== "slack_webhook") {
    throw new Error(
      `Selected credential is a "${cred.kind}", not a Slack webhook. Pick a slack_webhook credential.`,
    );
  }
  const webhookUrl = cred.secret.trim();
  // Slack webhooks live on hooks.slack.com — assert before fetch.
  let parsed: URL;
  try {
    parsed = new URL(webhookUrl);
  } catch {
    throw new Error("Stored Slack webhook URL is malformed.");
  }
  if (parsed.protocol !== "https:") {
    throw new Error(
      `Refusing to post over ${parsed.protocol} — Slack webhooks must be https.`,
    );
  }
  if (parsed.hostname !== "hooks.slack.com") {
    throw new Error(
      `Refusing to post: stored URL host is "${parsed.hostname}", expected hooks.slack.com.`,
    );
  }
  const text = config.message ? template(config.message, input) : input;
  const payload: Record<string, unknown> = { text };
  if (config.channel) payload.channel = config.channel;
  const result = await fetchWithLimits(
    parsed,
    {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "AgentForge/1.0" },
      body: JSON.stringify(payload),
    },
    config.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    MAX_RESPONSE_BYTES,
  );
  if (result.status >= 400) {
    throw new Error(`Slack webhook returned ${result.status}: ${result.body.slice(0, 500)}`);
  }
  return text;
}

export async function runTool(
  toolKind: string,
  input: string,
  rawConfig: Record<string, unknown> | undefined,
  userId?: string,
): Promise<string> {
  const config: ToolConfig = (rawConfig ?? {}) as ToolConfig;
  try {
    switch (toolKind) {
      case "http_request":
        return await runHttpRequest(input, config);
      case "web_search":
        return await runWebSearch(input, config);
      case "json_transform":
        return await runJsonTransform(input, config);
      case "slack_post_message":
        return await runSlackPostMessage(input, config, userId);
      default:
        throw new Error(
          `Unknown tool "${toolKind}". Supported: ${SUPPORTED_TOOLS.join(", ")}.`,
        );
    }
  } catch (err) {
    logger.error({ err, toolKind }, "Tool execution failed");
    throw err;
  }
}
