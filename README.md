# AgentForge

AgentForge is a visual editor for teams of AI agents. You draw the team on a canvas, press Run, and watch a lead agent pass the work to the others while every step and its token cost appear as they happen.

![A run of the sample workflow: the research lead hands off to a search tool, a researcher and a writer while the step log streams on the right](docs/run.gif)

## What you can do

- Build a workflow by dragging agents, an orchestrator and tools onto a canvas and connecting them.
- Give each agent its own instructions and model, then try it on its own in a chat playground.
- Run a workflow and follow it live. The active step glows, the path the work took animates, the step log streams in, and the token and cost totals count up.
- Open any past run to replay it at its own pace, run it again with the same input, or compare two runs step by step.
- Start runs from a webhook URL or a cron schedule. Publish a version and triggers keep using it while you edit the draft.
- Share a read-only link to a run.
- Save a Slack webhook or an API key. It is encrypted with AES-256-GCM and the API never sends it back.

## Try it in two minutes

You need Node 22.12 or later and pnpm 10. You don't need an API key, an account or a database.

```sh
git clone https://github.com/atalayd/agentforge.git
cd agentforge
pnpm install
pnpm dev
```

Open http://localhost:5173. You land on the dashboard as a local user, with one sample workflow called Research brief. Open it, press Run, then Start run.

With no OpenAI key, every agent answers with made-up sample text, web search returns example.org links, and the run page has a banner that says so. The timing, token counts and cost are simulated as well, so you can see how a run looks without paying for one.

Your data is kept in `.local/pglite`. Delete that folder to start fresh.

![The editor with the Research brief workflow: an orchestrator connected to a search tool, three agents and an output](docs/editor.png)

## How it works

```mermaid
flowchart LR
  UI["React app: canvas and run view"] -->|REST| API["Express API"]
  API -->|server-sent events| UI
  API --> EX["Executor"]
  EX --> M["OpenAI, or the demo model"]
  EX --> T["Tools: web search, HTTP, JSON, Slack"]
  EX --> DB[("Postgres, or embedded PGlite")]
```

The executor walks the graph in order, starting from the Input node. An orchestrator node offers its connected agents and tools to the model as functions, and the model picks which one to call next, for a set number of rounds. Each step is saved as an event and pushed to the browser over server-sent events. Replay and compare read those saved events, so you can play an old run back step by step or set it beside another.

## Connect real services

Copy `.env.example` to `.env` and fill in what you need. Restart `pnpm dev` after changing it.

- `OPENAI_API_KEY` switches demo mode off and calls the real models. `OPENAI_BASE_URL` points it at Azure OpenAI or another compatible endpoint.
- `DATABASE_URL` uses Postgres instead of the embedded database. Tables are created on start, so point it at an empty database the first time.
- `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` and `VITE_CLERK_PUBLISHABLE_KEY` turn on sign-in with Clerk. `ADMIN_EMAILS` lists who gets the admin page.
- `AGENTFORGE_ENCRYPTION_KEY` (64 hex characters) is required in production. In development a key file is created in `.local/`.

Web search uses the DuckDuckGo instant answer API and needs no key. The Slack tool posts through an incoming webhook you save under Settings.

A webhook trigger expects a JSON object and hands it to the workflow as text. Posting `{"topic": "Tidal power"}` makes that whole JSON string the run input.

## Good to know

AgentForge is a working prototype. These are the limits I know about:

- Steps run one at a time in graph order, even where two branches could run side by side.
- Stop cuts off the step that is running, and no later step starts. Tokens from the cut-off call are left out of the run's totals, though with a real key OpenAI may still bill for the part it already wrote.
- A past run is drawn on the workflow's current canvas. If you delete or move nodes after a run, its replay uses the new layout.
- Nodes that no path from the Input node reaches are skipped, so a node you dropped and never connected does not run.
- Demo answers are canned text with your topic dropped in. Two demo runs with the same input give the same text, so compare shows "Identical". Change the input to see a real difference.
- The HTTP tool resolves every host and refuses private, loopback and cloud metadata addresses, on each redirect too. It still lets a model fetch URLs, so think before you open it to strangers.
- Local mode has one user and no sign-in. Don't put it on the internet like that.
- The admin page, invite codes and the Pro tier were built for a hosted setup with Clerk sign-in. There is no billing behind the Pro tier. In local mode the admin page shows stats, users and activity, and invite codes are hidden.
- I have not tested real OpenAI calls, Clerk sign-in, Postgres or Slack posting in this version. The tests and the demo use the embedded database and the demo model.
- Editing the canvas needs a screen at least 768 pixels wide. On a phone you can open a workflow, run it and watch the run.
- `pnpm test` runs the API tests: how the orchestrator picks the next step, run states, stopping a run, replay and compare, credential encryption, token and cost totals, the admin user list and the HTTP tool's address checks.

## Licence

MIT. See [LICENSE](LICENSE).
