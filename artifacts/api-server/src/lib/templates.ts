import { db, agentsTable, workflowsTable, type InsertAgent, type Workflow, type WorkflowGraph } from "@workspace/db";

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
        data: {
          label: "Thread text",
          config: {
            exampleInput:
              "Maya: can we move the onboarding trial to next sprint?\nLeo: only if staging data access is sorted, still waiting on it\nMaya: ok, I'll ask platform today. Plan doc by Thursday?\nLeo: works for me",
          },
        },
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
        data: {
          label: "Email body",
          config: {
            exampleInput:
              "Hi, could you send the signed copy of the supplier agreement before Friday? Legal needs it to close the file. Thanks, Sam",
          },
        },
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
        data: { label: "Topic", config: { exampleInput: "Heat pumps in cold climates" } },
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

/**
 * The workflow every new account starts with. An orchestrator delegates to a
 * search tool and three agents, which makes it the best first run to watch.
 */
const RESEARCH_TEAM: WorkflowTemplate = {
  slug: "research-team",
  name: "Research brief",
  category: "Research",
  tagline: "A lead agent runs a search, a researcher, a writer and a fact checker.",
  description:
    "Give it a topic. The research lead sends it to a web search, hands the results to a researcher, passes the notes to a writer and asks a fact checker to review the draft before answering.",
  agents: [
    {
      key: "lead",
      spec: {
        name: "Research lead",
        description: "Plans the work and decides which teammate goes next.",
        role: "orchestrator",
        systemPrompt:
          "You are the research lead. Search first, then ask the researcher for notes, the writer for a one-page brief and the fact checker for a review. Answer with the final brief.",
        model: "gpt-5-mini",
        temperature: 0.3,
      },
    },
    {
      key: "researcher",
      spec: {
        name: "Researcher",
        description: "Turns search results into short, sourced notes.",
        role: "researcher",
        systemPrompt:
          "You are a researcher. Read the search results and list the four most useful findings as bullets, then name one gap in the evidence.",
        model: "gpt-5-mini",
        temperature: 0.4,
      },
    },
    {
      key: "writer",
      spec: {
        name: "Writer",
        description: "Writes a one-page brief from the notes.",
        role: "writer",
        systemPrompt:
          "You write one-page briefs for busy readers. Use the notes you are given, keep it under 150 words and end with what to watch next.",
        model: "gpt-5-mini",
        temperature: 0.7,
      },
    },
    {
      key: "checker",
      spec: {
        name: "Fact checker",
        description: "Checks each claim in the draft against the notes.",
        role: "checker",
        systemPrompt:
          "You are a fact checker. Check each claim in the draft against the notes, count how many are supported and suggest wording for any that are not.",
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
        position: { x: 0, y: 150 },
        data: { label: "Topic", config: { exampleInput: "Heat pumps in cold climates" } },
      },
      {
        id: "lead",
        type: "orchestrator",
        position: { x: 260, y: 150 },
        data: { label: "Research lead", agentId: "agentKey:lead", maxIterations: 6 },
      },
      {
        id: "search",
        type: "tool",
        position: { x: 560, y: -150 },
        data: { label: "Find sources", tool: "web_search", config: {} },
      },
      {
        id: "researcher",
        type: "agent",
        position: { x: 560, y: 40 },
        data: { label: "Researcher", agentId: "agentKey:researcher" },
      },
      {
        id: "writer",
        type: "agent",
        position: { x: 560, y: 250 },
        data: { label: "Writer", agentId: "agentKey:writer" },
      },
      {
        id: "checker",
        type: "agent",
        position: { x: 560, y: 460 },
        data: { label: "Fact checker", agentId: "agentKey:checker" },
      },
      {
        id: "output",
        type: "output",
        position: { x: 860, y: 150 },
        data: { label: "Finished brief" },
      },
    ],
    edges: [
      { id: "e-input-lead", source: "input", target: "lead" },
      { id: "e-lead-search", source: "lead", target: "search" },
      { id: "e-lead-researcher", source: "lead", target: "researcher" },
      { id: "e-lead-writer", source: "lead", target: "writer" },
      { id: "e-lead-checker", source: "lead", target: "checker" },
      { id: "e-lead-output", source: "lead", target: "output" },
    ],
  },
};

export const SAMPLE_TEMPLATE_SLUG = RESEARCH_TEAM.slug;

export const TEMPLATES: WorkflowTemplate[] = [RESEARCH_TEAM, SLACK_BOT, INBOX_TRIAGE, WEB_RESEARCH];

export function getTemplate(slug: string): WorkflowTemplate | undefined {
  return TEMPLATES.find((t) => t.slug === slug);
}

export type TemplateSource = {
  name: string;
  description: string;
  agents: Array<{ key: string; spec: WorkflowTemplate["agents"][number]["spec"] }>;
  graph: WorkflowGraph;
};

/**
 * Copies a template into a user's account: one new agent per template agent,
 * then a workflow whose nodes point at those agents. All or nothing.
 */
export async function createWorkflowFromTemplate(userId: string, tmpl: TemplateSource): Promise<Workflow> {
  return db.transaction(async (tx) => {
    const agentKeyToId: Record<string, string> = {};
    for (const a of tmpl.agents) {
      const [row] = await tx
        .insert(agentsTable)
        .values({
          userId,
          name: a.spec.name,
          description: a.spec.description ?? "",
          role: a.spec.role ?? "worker",
          systemPrompt: a.spec.systemPrompt ?? "",
          model: a.spec.model ?? "gpt-5-mini",
          temperature: a.spec.temperature ?? 1,
          tools: a.spec.tools ?? [],
          knowledge: a.spec.knowledge ?? "",
        })
        .returning({ id: agentsTable.id });
      agentKeyToId[a.key] = row.id;
    }

    const graph: WorkflowGraph = {
      nodes: tmpl.graph.nodes.map((n) => {
        const ref = n.data.agentId;
        if (typeof ref === "string" && ref.startsWith("agentKey:")) {
          const realId = agentKeyToId[ref.slice("agentKey:".length)];
          if (!realId) throw new Error(`Template "${tmpl.name}" references unknown agent key: ${ref}`);
          return { ...n, data: { ...n.data, agentId: realId } };
        }
        return n;
      }),
      edges: tmpl.graph.edges.map((e) => ({ ...e })),
    };

    const [created] = await tx
      .insert(workflowsTable)
      .values({ userId, name: tmpl.name, description: tmpl.description, graph })
      .returning();
    return created;
  });
}
