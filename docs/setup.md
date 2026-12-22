# Setup and notes

## Connect real services

Copy `.env.example` to `.env` in the repo folder and fill in what you need. Restart `pnpm dev` after changing it.

| Variable | What it does |
| --- | --- |
| `OPENAI_API_KEY` | Switches demo mode off and calls the real models. |
| `OPENAI_BASE_URL` | Points the app at Azure OpenAI or another compatible endpoint. |
| `AGENTFORGE_DEMO` | Set to `1` to stay in demo mode even with a key. |
| `DATABASE_URL` | Uses Postgres instead of the embedded database. Tables are created on start, so point it at an empty database the first time. |
| `AGENTFORGE_DATA_DIR` | Moves the embedded database. `memory://` keeps nothing between runs. |
| `PORT`, `WEB_PORT` | Ports for the API and the web app. |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`, `VITE_CLERK_PUBLISHABLE_KEY` | Turn on sign-in with Clerk. |
| `ADMIN_EMAILS` | Who gets the admin page once sign-in is on. |
| `AGENTFORGE_ENCRYPTION_KEY` | 64 hex characters. Required in production. In development a key file is created in `.local/`. |
| `ALLOWED_ORIGINS` | Browser origins allowed to call the API. Required in production. |

Your data is kept in `.local/pglite`. Delete that folder to start fresh.

## Tools and triggers

Web search uses the DuckDuckGo instant answer API and needs no key. The Slack tool posts through an incoming webhook that you save under Settings. Saved secrets are encrypted with AES-256-GCM and the API never sends them back.

A webhook trigger expects a JSON object and hands it to the workflow as text. Posting `{"topic": "Tidal power"}` makes that whole JSON string the run input.

## The editor

![The editor with the Research brief workflow: an orchestrator connected to a search tool, three agents and an output](editor.png)

Editing the canvas needs a screen at least 768 pixels wide. On a phone you can open a workflow, run it and watch the run.

## More limits

- Stop cuts off the step that is running, and no later step starts. Tokens from the cut-off call are left out of the run's totals, though with a real key OpenAI may still bill for the part it already wrote.
- Nodes that no path from the Input node reaches are skipped, so a node you dropped and never connected does not run.
- Demo answers are canned text with your topic dropped in. Two demo runs with the same team and input give the same text, so compare shows "Identical". Change the input or the team to see a difference.
- The HTTP tool resolves every host and checks the address again on each redirect.
- The admin page, invite codes and the Pro tier were built for a hosted setup with Clerk sign-in. There is no billing behind the Pro tier. In local mode the admin page shows stats, users and activity, and invite codes are hidden.
- AgentForge is a working prototype. Each chunk of streamed text is saved as its own database row, which I have not tested with long runs or many users.

## Tests

`pnpm test` runs the API tests: how the lead picks the next step, run states, stopping a run, replay and compare, credential encryption, token and cost totals, the admin user list and the HTTP tool's address checks. `pnpm run typecheck` and `pnpm run build` check and build every package.
