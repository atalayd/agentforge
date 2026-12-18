// Demo mode: sample replies used when no OpenAI key is configured. They are
// deterministic for a given input, so two runs of the same request produce the
// same text, and they are written to read like a real team of agents so the
// run view is worth watching without a key.

export type DemoRole =
  | "orchestrator"
  | "researcher"
  | "writer"
  | "checker"
  | "summarizer"
  | "classifier"
  | "synthesizer"
  | "assistant";

export function demoRoleFor(systemPrompt: string): DemoRole {
  const p = systemPrompt.toLowerCase();
  if (/orchestrat|research lead|you lead|manager/.test(p)) return "orchestrator";
  if (/fact[- ]?check|verify|review/.test(p)) return "checker";
  if (/classif|triage/.test(p)) return "classifier";
  if (/synthesi[sz]e .*search results|raw web search/.test(p)) return "synthesizer";
  if (/summari[sz]|distill|bullet point/.test(p)) return "summarizer";
  if (/research/.test(p)) return "researcher";
  if (/writ|draft|editor/.test(p)) return "writer";
  return "assistant";
}

/** Small stable hash so the same input always picks the same variant. */
export function hashText(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(items: readonly T[], seed: number, offset = 0): T {
  return items[(seed + offset) % items.length];
}

/** First line of the request, trimmed to something that reads as a topic. */
export function topicOf(input: string): string {
  const firstLine = input.trim().split(/\n/)[0] ?? "";
  const cleaned = firstLine
    .replace(/^(please\s+)?(write|research|summari[sz]e|find|draft|give me|tell me about)\s+(a\s+|an\s+|the\s+)?(short\s+)?(brief|summary|note)?\s*(on|about)?\s*/i, "")
    .replace(/[.?!]+$/, "")
    .trim();
  const topic = cleaned || firstLine.trim() || "the request";
  if (topic.length <= 60) return topic;
  // Long inputs read better as their first clause than as a cut-off sentence.
  const clause = topic.split(/[:;,.]/)[0].trim();
  if (clause.length >= 12 && clause.length <= 60) return clause;
  const cut = topic.slice(0, 60);
  return cut.slice(0, cut.lastIndexOf(" ") > 30 ? cut.lastIndexOf(" ") : 60).trim();
}

const FINDINGS = [
  "Most recent sources agree on the direction of change but disagree on its size.",
  "The most quoted figure comes from a single industry survey of about 1,200 respondents.",
  "Two of the sources are more than 18 months old and predate the latest pricing changes.",
  "Adoption is uneven: large teams report it in production, smaller teams mostly in pilots.",
  "Cost is the reason given most often for slowing down, ahead of skills and data quality.",
  "Regulators have published guidance but no binding rules yet in most regions.",
  "Case studies focus on time saved; very few measure error rates before and after.",
] as const;

const WATCH = [
  "whether the survey numbers hold up in a second, independent study",
  "how pricing moves over the next two quarters",
  "what the first audits of production systems find",
  "whether smaller teams move from pilots into production",
] as const;

function bulletFindings(seed: number, count: number): string[] {
  const out: string[] = [];
  for (let i = 0; out.length < count; i++) {
    const f = pick(FINDINGS, seed, i * 3);
    if (!out.includes(f)) out.push(f);
  }
  return out;
}

function researcherReply(input: string, seed: number): string {
  const topic = topicOf(input);
  const findings = bulletFindings(seed, 4);
  return [
    `Research notes: ${topic}`,
    "",
    ...findings.map((f) => `- ${f}`),
    "",
    `Gap: none of the sources compare results across more than one year, so trend claims about ${topic.toLowerCase()} should stay cautious.`,
  ].join("\n");
}

function writerReply(input: string, seed: number): string {
  const topic = topicOf(input);
  const [a, b] = bulletFindings(seed, 2);
  return [
    `${topic}: a one-page brief`,
    "",
    `${a} ${b}`,
    "",
    `For a team deciding what to do next, the useful reading is that the evidence is good enough to run a small, measured pilot and not yet good enough to plan a full rollout. Set a baseline before you start, so you can show the effect rather than describe it.`,
    "",
    `Worth watching: ${pick(WATCH, seed)}.`,
  ].join("\n");
}

function checkerReply(_input: string, seed: number): string {
  const checked = 4 + (seed % 3);
  return [
    `Checked ${checked} claims against the research notes.`,
    `- ${checked - 1} are supported by at least two sources.`,
    "- 1 rests on a single survey. Suggested wording: \"one industry survey found\" in place of \"studies show\".",
    "No numbers were changed. The brief is ready to send.",
  ].join("\n");
}

function summarizerReply(input: string, seed: number): string {
  const topic = topicOf(input);
  return [
    `- Decision: go ahead with ${topic.toLowerCase()} as a two-week trial, owned by the platform team.`,
    `- Blocker: ${pick(["access to the staging data is still pending", "the budget sign-off is waiting on finance", "two reviewers are out until Monday"], seed)}.`,
    "- Next step: share a one-page plan in the channel by Thursday.",
  ].join("\n");
}

function classifierReply(input: string): string {
  const t = input.toLowerCase();
  if (/urgent|asap|today|immediately|deadline/.test(t)) return "URGENT_REPLY";
  if (/unsubscribe|newsletter|no-reply|noreply|digest/.test(t)) return "ARCHIVE";
  if (/\?|could you|can you|please send|need (the|your)/.test(t)) return "NEEDS_INFO";
  return "FYI";
}

function synthesizerReply(input: string, seed: number): string {
  const topic = topicOf(input);
  const [a, b, c] = bulletFindings(seed, 3);
  return [
    `${a} [1] ${b} [2] Taken together, the results suggest that ${topic.toLowerCase()} is worth a careful pilot, with the caveat that ${c.charAt(0).toLowerCase()}${c.slice(1)} [3]`,
    "",
    "Sources:",
    "[1] https://example.org/sample-source-1",
    "[2] https://example.org/sample-source-2",
    "[3] https://example.org/sample-source-3",
  ].join("\n");
}

function assistantReply(input: string, seed: number): string {
  const topic = topicOf(input);
  return [
    `Here is a first pass at ${topic.toLowerCase()}.`,
    "",
    `${pick(FINDINGS, seed)} A sensible next step is to agree on one measure of success, try it on a small scope, and review the result after two weeks.`,
  ].join("\n");
}

export function demoReply(role: DemoRole, input: string): string {
  const seed = hashText(input);
  switch (role) {
    case "researcher":
      return researcherReply(input, seed);
    case "writer":
      return writerReply(input, seed);
    case "checker":
      return checkerReply(input, seed);
    case "summarizer":
      return summarizerReply(input, seed);
    case "classifier":
      return classifierReply(input);
    case "synthesizer":
      return synthesizerReply(input, seed);
    case "orchestrator":
    case "assistant":
      return assistantReply(input, seed);
  }
}

/** What the demo web search tool returns. Made-up results on example.org. */
export function demoSearchResults(query: string): string {
  const seed = hashText(query);
  const topic = topicOf(query);
  const slug = topic.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "topic";
  const titles = [
    `${topic}: what changed this year`,
    `A practical guide to ${topic.toLowerCase()}`,
    `Survey: how teams use ${topic.toLowerCase()} today`,
    `${topic}, costs and trade-offs`,
  ];
  return [
    `# ${topic}`,
    "Results (sample data, demo mode):",
    ...titles.map((t, i) => `- ${t}. ${pick(FINDINGS, seed, i * 2)} (https://example.org/${slug}-${i + 1})`),
  ].join("\n");
}

/**
 * The orchestrator's final answer in demo mode: the writer's draft when there
 * is one, followed by the reviewer's verdict, otherwise the last child output.
 */
export function demoOrchestratorAnswer(
  childOutputs: Array<{ name: string; output: string }>,
): string {
  if (childOutputs.length === 0) return "No connected agents produced output.";
  const draft =
    childOutputs.find((c) => /writ|draft/i.test(c.name)) ?? childOutputs[childOutputs.length - 1];
  const review = childOutputs.find((c) => /check|review|verif/i.test(c.name));
  const verdict = review?.output.split("\n").find((l) => l.startsWith("No numbers") || l.startsWith("Checked"));
  return verdict ? `${draft.output}\n\nReview: ${verdict}` : draft.output;
}

/**
 * How long a demo call takes, in ms, before the first token arrives. Varies
 * with the input so the run does not tick like a metronome.
 */
export function demoLatencyMs(input: string, base: number): number {
  return base + (hashText(input) % 400);
}
