import OpenAI from "openai";

// Lazy, non-throwing client. Previously this module threw at import time when
// AI_INTEGRATIONS_OPENAI_API_KEY / _BASE_URL were missing, which crashed the
// server at boot in any environment without provisioned keys (e.g. fresh local
// checkout, CI, a freshly migrated host before secrets are wired in).
//
// Now: we always export a usable `openai` proxy, but real API calls only
// succeed when both env vars are set. Callers that need to detect "no real
// provider" should import { isOpenAIConfigured } and branch to mocks.
//
// See artifacts/api-server/src/lib/ai.ts for the project's mock-aware wrapper.

const baseURL = process.env.AI_INTEGRATIONS_OPENAI_BASE_URL;
const apiKey = process.env.AI_INTEGRATIONS_OPENAI_API_KEY;

// Base URL is optional — when unset we fall back to OpenAI's official endpoint.
// What actually decides "configured" is whether a non-placeholder API key is
// present. This matches .env.example,
// which documents AI_INTEGRATIONS_OPENAI_BASE_URL as optional.
export const isOpenAIConfigured: boolean = Boolean(
  apiKey &&
    !apiKey.includes("REPLACE_ME") &&
    !apiKey.includes("placeholder") &&
    apiKey !== "missing-key-set-AI_INTEGRATIONS_OPENAI_API_KEY",
);

if (!isOpenAIConfigured) {
  // Soft warning so it shows up in logs but does not crash boot.
  // eslint-disable-next-line no-console
  console.warn(
    "[openai] AI_INTEGRATIONS_OPENAI_API_KEY / _BASE_URL not fully configured. " +
      "Real OpenAI calls will fail. Set AGENTFORGE_MOCK_AI=1 to use mocks, " +
      "or provision the keys before invoking the executor.",
  );
}

export const openai = new OpenAI({
  apiKey: apiKey || "missing-key-set-AI_INTEGRATIONS_OPENAI_API_KEY",
  baseURL: baseURL || "https://api.openai.com/v1",
});
