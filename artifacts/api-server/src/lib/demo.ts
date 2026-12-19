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
  const firstLine = (input.trim().split(/\n/)[0] ?? "").replace(/^#+\s*/, "");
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

/** "heat pumps" -> "Heat pumps", for the start of a title or sentence. */
function asTitle(topic: string): string {
  return topic.charAt(0).toUpperCase() + topic.slice(1);
}

/**
 * "Heat pumps in Europe" -> "heat pumps in Europe", for the middle of a
 * sentence. Only the first letter changes, and not at all for acronyms.
 */
function inSentence(topic: string): string {
  if (/^[A-Z]{2}/.test(topic)) return topic;
  return topic.charAt(0).toLowerCase() + topic.slice(1);
}

// Written to read correctly whatever the topic is, because the demo has no
// idea what the topic means.
const FINDINGS = [
  "Recent sources agree on the direction of change but not on its size.",
  "The figure quoted most often comes from one survey of about 1,200 people.",
  "Two of the sources are more than 18 months old, so their cost figures may be out of date.",
  "Results vary more by region than by anything else the sources mention.",
  "Cost is the concern the sources raise most often.",
  "A few governments have published guidance. Binding rules are rare.",
  "Most case studies report what went well. Few report what went wrong.",
] as const;

const WATCH = [
  "whether the survey figures hold up in a second, independent study",
  "how costs change over the next year",
  "what the first independent reviews find",
  "whether the early results hold up at a larger scale",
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
    `Research notes: ${asTitle(topic)}`,
    "",
    ...findings.map((f) => `- ${f}`),
    "",
    "Gap: no source follows results for more than a year, so treat claims about long-term trends with care.",
  ].join("\n");
}

/** The researcher's bullets, when the request carries them along. */
function notesIn(input: string): string[] {
  const at = input.indexOf("Research notes:");
  if (at < 0) return [];
  return input
    .slice(at)
    .split("\n")
    .filter((l) => l.startsWith("- "))
    .map((l) => l.slice(2).trim());
}

function writerReply(input: string, seed: number): string {
  const topic = topicOf(input);
  // Use the researcher's notes when they were passed along, so the brief
  // repeats what the notes say instead of inventing new findings.
  const notes = notesIn(input);
  const [a, b] = notes.length >= 2 ? notes : bulletFindings(seed, 2);
  return [
    `${asTitle(topic)}: a one-page brief`,
    "",
    `${a} ${b}`,
    "",
    "Our reading: start with a small trial. The evidence is thin, so write down the starting figures first and compare them after three months.",
    "",
    `Worth watching: ${pick(WATCH, seed)}.`,
  ].join("\n");
}

function checkerReply(_input: string, seed: number): string {
  const checked = 4 + (seed % 3);
  return [
    `Checked ${checked} claims against the research notes.`,
    `- ${checked - 1} are supported by at least two sources.`,
    "- 1 rests on a single survey. Suggested wording: \"one survey found\" in place of \"studies show\".",
    "No numbers were changed. The brief is ready to send.",
  ].join("\n");
}

function summarizerReply(_input: string, seed: number): string {
  return [
    "- Decision: the plan goes ahead once the blocker below is cleared.",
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
    `${a} [1] ${b} [2] Taken together, the sources support a small trial of ${inSentence(topic)}. One caveat: ${c.charAt(0).toLowerCase()}${c.slice(1)} [3]`,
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
    `Here is a first pass at ${inSentence(topic)}.`,
    "",
    `${pick(FINDINGS, seed)} A good next step is to pick one measure of success and try it on a small scale for two weeks.`,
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
    `${asTitle(topic)}: what changed this year`,
    `A practical guide to ${inSentence(topic)}`,
    `Survey: what people report about ${inSentence(topic)}`,
    `${asTitle(topic)}: costs and trade-offs`,
  ];
  return [
    `# ${asTitle(topic)}`,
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
