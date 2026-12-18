# AgentForge

AgentForge is a visual editor for AI agent workflows. You connect agents and tools on a canvas, run the graph, and watch each node's output stream in.

Every run is saved as a list of events. That makes it possible to replay a run on the canvas, compare two runs node by node, or fork one and try again after changing a prompt.

## Features

- A React Flow canvas with a JSON and YAML editor for the same graph, plus saved versions you can compare.
- Agents with their own prompt, model, temperature and reference text.
- Orchestrator nodes that choose which connected agent to call next, with a limit on the number of rounds.
- Tool nodes for HTTP requests, DuckDuckGo search, JSON transforms and Slack messages.
- Runs started by hand, by webhook or on a cron schedule.
- Token and cost totals on each run, and read-only share links.
- An encrypted credentials store, an audit log, and an admin page for users and invite codes.
- A mock mode that returns fixed responses, so you can run workflows without an OpenAI key.

## How it works

The server validates the graph, sorts it topologically, and runs the nodes in order. Each step writes an event to Postgres and sends it to the browser over server-sent events. Replay, comparison and sharing all read from that same event log.

Orchestrators pass their connected agents to the model as callable functions. The model picks one, reads the answer, and either calls another or finishes.

The API is described in `lib/api-spec/openapi.yaml`. Orval generates the React Query hooks and Zod schemas from it, so the client and server share one definition.

| Path | Contents |
| --- | --- |
| `artifacts/agentforge` | React frontend |
| `artifacts/api-server` | Express API, workflow executor, scheduler |
| `lib/db` | Drizzle schema |
| `lib/api-spec`, `lib/api-zod`, `lib/api-client-react` | API description and generated code |
| `lib/integrations-openai-ai-server` | OpenAI client |

## Run it

You need Node 22.9 or later, pnpm, a Postgres database and a free Clerk application for sign-in.

```sh
pnpm install
cp .env.example .env                           # add DATABASE_URL and your Clerk keys
pnpm --filter @workspace/db push               # create the tables
pnpm --filter @workspace/api-server dev        # API on port 8080
pnpm --filter @workspace/agentforge dev        # app at http://localhost:5173
```

The example file turns mock mode on. To use real models, set `AI_INTEGRATIONS_OPENAI_API_KEY` and remove `AGENTFORGE_MOCK_AI`.

```sh
pnpm typecheck
pnpm build
```

## Limitations

- There are no automated tests yet. The graph validator and the executor should get them first.
- Nodes run one at a time, including branches that could run in parallel.
- Cron jobs live in the API process, so running more than one instance would fire them more than once.
- The HTTP tool blocks private addresses by hostname only. Before exposing it to untrusted users, it should also check the resolved IP and any redirects.

## Stack

React 19, Vite, React Flow, Tailwind CSS, Express 5, Drizzle, Postgres, Clerk, OpenAI, TypeScript
