# AgentForge

Build a team of AI agents by drawing it.

You create agents, give each one a job, and connect them on a canvas. An orchestrator acts as the manager: it reads the request, decides which agent or tool to use next, and puts the answer together.

![AgentForge editor with an orchestrator connected to three agents and a search tool](docs/editor.png)

*Sample workflow: a research lead hands work to a researcher, a search tool, a writer and a fact checker.*

## How it works

1. Create agents. Each has its own instructions, model and reference text.
2. Drag them onto the canvas and connect them to an orchestrator or to each other.
3. Press Run and watch each step stream in.
4. Open a past run to replay it, compare it with another, or change something and try again.

## The pieces

| Piece | What it does |
| --- | --- |
| Agent | Does one job, such as researching or writing |
| Orchestrator | Chooses which connected agent or tool to use next |
| Tool | Searches the web, calls an API, reshapes JSON or posts to Slack |
| Trigger | Starts a workflow from a webhook or on a schedule |

## Example workflows

Three templates are included:

- Slack summary: turns a long thread into three bullets and posts them to a channel.
- Inbox triage: labels an email as urgent, waiting on information, FYI or archive.
- Web research: searches a topic and writes a short brief with sources.

You can also track tokens and cost per run, share a run with a read-only link, and store API credentials encrypted.

## Run it

You need Node 22.9 or later, pnpm, a Postgres database and a free Clerk application for sign-in.

```sh
pnpm install
cp .env.example .env                       # add DATABASE_URL and your Clerk keys
pnpm --filter @workspace/db push           # create the tables
pnpm --filter @workspace/api-server dev    # API on port 8080
pnpm --filter @workspace/agentforge dev    # app at http://localhost:5173
```

It starts in mock mode, which returns canned answers so you can try it without an OpenAI key. For real answers, set `AI_INTEGRATIONS_OPENAI_API_KEY` and remove `AGENTFORGE_MOCK_AI`.

## Good to know

- There are no automated tests yet.
- Steps run one at a time, even on branches that could run in parallel.
- The HTTP tool checks for private addresses by hostname only, so it needs stronger checks before you open it to strangers.

Built with React, TypeScript, React Flow, Express, Postgres, Drizzle and the OpenAI API. The frontend is in `artifacts/agentforge` and the API in `artifacts/api-server`.
