import type { WorkflowGraph, InsertAgent } from "@workspace/db";

/**
 * A template is a self-contained workflow + the agents it depends on.
 * Instantiating a template creates fresh copies of all agents in the
 * user's account, then a workflow that wires them together. Nothing is
 * shared with the original template after instantiation.
 */
export interface WorkflowTemplate {
  slug: string;
  name: string;
  category: string;
  description: string;
  /** One-line value prop for the catalog tile. */
  tagline: string;
  /** Logical agent definitions. Each gets a real agent row on instantiation. */
  agents: Array<{
    /** Stable key referenced by graph nodes — replaced with a real UUID at instantiation time. */
    key: string;
    spec: Omit<InsertAgent, "tools" | "knowledge"> & { tools?: string[]; knowledge?: string };
  }>;
  /** Workflow graph. Use `agentKey:<key>` as the agentId placeholder for agent nodes. */
  graph: WorkflowGraph;
}

const SLACK_BOT: WorkflowTemplate = {
  slug: "slack-thread-summarizer",
  name: "Slack Thread Summarizer",
  category: "Slack",
  tagline: "Pipe a long Slack thread in, get a 3-bullet summary posted back.",
  description:
    "Send any text payload to the input. The summarizer agent condenses it into 3 bullet points, then posts the result to a Slack channel via your stored webhook credential.",
  agents: [
    {
      key: "summarizer",
      spec: {
        name: "Slack Summarizer",
        description: "Condenses long text into 3 actionable bullets.",
        role: "summarizer",
        systemPrompt:
          "You are an expert at distilling long Slack threads. Output exactly 3 bullet points, each one line, capturing the most important decisions, blockers, and next steps. No preamble, no commentary.",
        model: "gpt-5-mini",
        temperature: 0.3,
      },
    },
  ],
  graph: {
    nodes: [
      {
        id: "input",
        type: "input",
        position: { x: 80, y: 200 },
        data: { label: "Thread text" },
      },
      {
        id: "agent-summarize",
        type: "agent",
        position: { x: 320, y: 200 },
        data: { label: "Summarize", agentId: "agentKey:summarizer" },
      },
      {
        id: "tool-slack",
        type: "tool",
        position: { x: 580, y: 200 },
        data: {
          label: "Post to Slack",
          tool: "slack_post_message",
          config: {
            credentialId: "",
            message: "*Thread summary*\n{{input}}",
          },
        },
      },
      {
        id: "output",
        type: "output",
        position: { x: 840, y: 200 },
        data: { label: "Done" },
      },
    ],
    edges: [
      { id: "e1", source: "input", target: "agent-summarize" },
      { id: "e2", source: "agent-summarize", target: "tool-slack" },
      { id: "e3", source: "tool-slack", target: "output" },
    ],
  },
};

const INBOX_TRIAGE: WorkflowTemplate = {
  slug: "inbox-triage",
  name: "Inbox Triage Classifier",
  category: "Email",
  tagline: "Drop in an email body, get a priority + suggested action label.",
  description:
    "A classifier agent reads the email body and outputs one of: URGENT_REPLY, NEEDS_INFO, FYI, ARCHIVE. Pipe the result into your downstream automation (Zapier, Slack, your own webhook) via the HTTP node.",
  agents: [
    {
      key: "triager",
      spec: {
        name: "Inbox Triager",
        description: "Classifies emails into action buckets.",
        role: "classifier",
        systemPrompt:
          "Classify the email into exactly one of: URGENT_REPLY (needs human reply within 4 hours), NEEDS_INFO (waiting on data from someone), FYI (informational only, no action), ARCHIVE (newsletter, automated, low signal). Output ONLY the single token. No explanation.",
        model: "gpt-5-mini",
        temperature: 0,
      },
    },
  ],
  graph: {
    nodes: [
      {
        id: "input",
        type: "input",
        position: { x: 80, y: 200 },
        data: { label: "Email body" },
      },
      {
        id: "agent-triage",
        type: "agent",
        position: { x: 320, y: 200 },
        data: { label: "Triage", agentId: "agentKey:triager" },
      },
      {
        id: "output",
        type: "output",
        position: { x: 580, y: 200 },
        data: { label: "Category" },
      },
    ],
    edges: [
      { id: "e1", source: "input", target: "agent-triage" },
      { id: "e2", source: "agent-triage", target: "output" },
    ],
  },
};

const WEB_RESEARCH: WorkflowTemplate = {
  slug: "web-research-brief",
  name: "Web Research Brief",
  category: "Research",
  tagline: "Topic in, fully-cited 1-paragraph brief out.",
  description:
    "Searches the web for the input topic via DuckDuckGo, then a research agent synthesizes the results into a single paragraph with inline source citations.",
  agents: [
    {
      key: "researcher",
      spec: {
        name: "Research Synthesizer",
        description: "Turns raw search results into a cited brief.",
        role: "researcher",
        systemPrompt:
          "You receive raw web search results. Synthesize them into ONE paragraph (~120 words) that answers the original query. Include inline citations like [1], [2] referencing the source URLs. End with a newline-separated 'Sources:' list mapping each citation number to its URL.",
        model: "gpt-5-mini",
        temperature: 0.4,
      },
    },
  ],
  graph: {
    nodes: [
      {
        id: "input",
        type: "input",
        position: { x: 80, y: 200 },
        data: { label: "Topic" },
      },
      {
        id: "tool-search",
        type: "tool",
        position: { x: 320, y: 200 },
        data: { label: "Web search", tool: "web_search", config: {} },
      },
      {
        id: "agent-write",
        type: "agent",
        position: { x: 580, y: 200 },
        data: { label: "Synthesize", agentId: "agentKey:researcher" },
      },
      {
        id: "output",
        type: "output",
        position: { x: 840, y: 200 },
        data: { label: "Brief" },
      },
    ],
    edges: [
      { id: "e1", source: "input", target: "tool-search" },
      { id: "e2", source: "tool-search", target: "agent-write" },
      { id: "e3", source: "agent-write", target: "output" },
    ],
  },
};

export const TEMPLATES: WorkflowTemplate[] = [SLACK_BOT, INBOX_TRIAGE, WEB_RESEARCH];

export function getTemplate(slug: string): WorkflowTemplate | undefined {
  return TEMPLATES.find((t) => t.slug === slug);
}
