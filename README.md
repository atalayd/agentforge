# AgentForge

AgentForge lets you draw a team of AI agents on a canvas and press Run. A lead agent passes the work around while you watch each step, the token count and the estimated cost arrive live.

![A run of the sample team: the research lead calls a search tool, a researcher, a writer and a fact checker in turn while tokens and cost count up, then the finished brief appears](docs/run.gif)

**[Open AgentForge in your browser](https://www.atalaydurdu.com/live/agentforge#/workflows/00000000-0000-4000-b000-000000000001)**. There is nothing to install, the data is made up and a reload starts over.

## Things to try

The link opens a sample team with one lead and four helpers. Each of these takes under a minute on a computer.

1. Press **Watch them work** and follow the orange node. Note what the run cost.
2. Open **Runs** in the sidebar, view a run from an earlier day and press **Replay**.
3. Go back to the Research brief workflow, click **Fact checker** and press Delete. Then press **Run** and **Start run**. Set the cost and the end of the answer beside your first run.

## How it works

```mermaid
%%{init: {"flowchart": {"rankSpacing": 26, "nodeSpacing": 22}}}%%
flowchart LR
  UI["Canvas and<br/>run view"] --> API["Express<br/>API"]
  API --> EX["Executor"]
  EX --> M["OpenAI or<br/>demo model"]
  EX --> T["Search, HTTP,<br/>JSON, Slack"]
  EX -- every step --> DB[("Postgres<br/>or PGlite")]
  DB --> V["Replay,<br/>compare,<br/>share"]
  EX -. live events .-> UI
  V ~~~ gap["&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;"]
  style gap fill:none,stroke:none
```

The executor walks the graph from the Input node. A lead (the Orchestrator node) offers the agents and tools connected to it to the model as functions, and the model picks which one to call next, for a set number of rounds.

The design decision I would defend is that everything a run does is saved as an event before the browser hears about it: a step starting, a chunk of text, a new cost total. The live view is drawn from those events, and replay reads the same rows again. Compare and the shared run page are built from them too. An old run can be watched again without calling a model, and there is no second record that could disagree with the first.

You can also give each agent its own instructions and model, try it alone in a chat playground, start runs from a webhook or a cron schedule, publish a version that triggers keep using while you edit, and save a Slack webhook or API key that is encrypted and never sent back.

## Run it yourself

You need Node 22.12 or later and pnpm 10. You don't need an API key, an account or a database.

```sh
git clone https://github.com/atalayd/agentforge.git
cd agentforge
pnpm install
pnpm dev
```

Open http://localhost:5173, open the Research brief workflow, press **Run**, then **Start run**.

With no OpenAI key the app is in demo mode, and the run page says so. Agents answer with made-up text, web search returns example.org links, and the timing, token counts and cost are simulated. The lead's choices are scripted as well: it calls each connected helper once, in order. With a real key the model decides.

## Good to know

- I have not tested real OpenAI calls, Clerk sign-in, Postgres or Slack posting in this version. The tests and the demo use the embedded database and the demo model.
- Steps run one at a time, even where two branches could run side by side.
- A past run is drawn on the workflow's current canvas. If you delete a node afterwards, replay leaves it off the canvas and compare leaves it out.
- The HTTP tool refuses private, loopback and cloud metadata addresses, but it still lets a model fetch public URLs. Think before you open it to strangers.
- Without sign-in there is one local user. Don't put it on the internet like that.

Real models, Postgres, sign-in, environment variables and the remaining notes are in [docs/setup.md](docs/setup.md).

## Licence

MIT. See [LICENSE](LICENSE).
