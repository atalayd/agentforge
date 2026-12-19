import OpenAI from "openai";

// Importing this module never throws. Without a usable OPENAI_API_KEY the
// server runs in demo mode (see artifacts/api-server/src/lib/ai.ts) and this
// client is never called.
const apiKey = process.env.OPENAI_API_KEY?.trim();
const baseURL = process.env.OPENAI_BASE_URL?.trim();

export const isOpenAIConfigured: boolean = Boolean(
  apiKey && !apiKey.includes("REPLACE_ME") && !apiKey.includes("placeholder"),
);

export const openai = new OpenAI({
  apiKey: apiKey || "not-configured",
  baseURL: baseURL || "https://api.openai.com/v1",
});
