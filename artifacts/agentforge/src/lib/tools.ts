export interface ToolDefinition {
  id: string;
  label: string;
  description: string;
}

export const AVAILABLE_TOOLS: ToolDefinition[] = [
  {
    id: "web_search",
    label: "Web Search",
    description: "Look up information on the public web.",
  },
  {
    id: "http_fetch",
    label: "HTTP Fetch",
    description: "Fetch a URL and read its plain-text content.",
  },
  {
    id: "calculator",
    label: "Calculator",
    description: "Evaluate arithmetic and simple math expressions.",
  },
  {
    id: "summarize",
    label: "Summarizer",
    description: "Condense long text into a short summary.",
  },
];
