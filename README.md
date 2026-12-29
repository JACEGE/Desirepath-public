# desirepath

A browser agent for Playwright that learns its way. The first time it does a task, a language model plans the steps. What worked is
kept as a route in a navigation graph, and the next time the same task runs without a model.

It is an experiment, not a finished product. It is not on npm, and its interfaces change without notice.

## How it decides

1. **Graph:** a known route is replayed and every step is verified on the page. No model.
2. **Haiku** plans what is unknown, several steps at a time.
3. **Jev**, a small model that only answers closed questions, finds the elements that are meant and objects to steps that do not fit the task.
4. **Vision:** where the page has no usable DOM, a detector finds the controls in a screenshot.

"Done" is only believed when the page proves it. More in [docs/architecture.md](docs/architecture.md).

## Try it

You need Node 22.18 or newer, [pnpm](https://pnpm.io/installation), and an [Anthropic API key](https://platform.claude.com/).

```sh
pnpm install
pnpm --filter @desirepath/agent exec playwright install --with-deps chromium
cp .env.example .env    # then put your keys in
pnpm try https://demo.playwright.dev/todomvc/ "Add the todo item: buy milk" --show
```

Run the last command twice: the second run replays the route from `desirepath.db`. Values for forms are passed by name and never
reach a model or the graph:

```sh
pnpm try https://the-internet.herokuapp.com/login "Log in" username=tomsmith password=SuperSecretPassword!
```

| Key                 | Needed | For                                                                                      |
| ------------------- | ------ | ---------------------------------------------------------------------------------------- |
| `ANTHROPIC_API_KEY` | yes    | planning and everything else that needs a language model                                 |
| `TYPESAFE_API_KEY`  | no     | Jev. Without it the agent works, but nobody checks its steps, and all benchmarks used it |

The detector for pages without a DOM is optional, see [packages/vision](packages/vision/README.md).

## Use it in code

```ts
import { chromium } from "playwright";
import { Agent, createDefaultDeps } from "@desirepath/agent";

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("https://the-internet.herokuapp.com/login");

const { deps } = createDefaultDeps({ env: process.env });
const variables = { username: "tomsmith", password: "SuperSecretPassword!" };
const agent = new Agent(page, { variables, dbPath: "routes.db" }, deps);
const result = await agent.run("Log in");
console.log(result.success, result.reason, result.metrics);
```

Clicks that cannot be undone (buy, send, delete) are denied unless `deps.confirm` allows them.

## Where it stands

Against Stagehand 4.5 with the same model on 16 tasks, two first runs each (2026-12-24):

|               | desirepath   | Stagehand 4.5.0 |
| ------------- | ------------ | --------------- |
| Solved        | 28 of 32     | 27 of 32        |
| Wrongly done  | 2            | 0               |
| Median / mean | 6.4 / 10.7 s | 7.3 / 10.2 s    |

That is a tie: the difference is within chance, the Stagehand runs are a day older, some of the tasks had been used to find bugs in
desirepath, and Stagehand was held to 15 turns, which cut off some of its runs. Repeats are where a graph pays: 34 of 50 needed no Haiku and took 1.0 s on average.
Much has changed since, and **the current version has not been benchmarked**. If you have the hardware and a few dollars, that is
the most useful thing you can do: [docs/benchmark.md](docs/benchmark.md).

## Development

```sh
pnpm test           # starts Chromium, no keys needed
pnpm lint && pnpm typecheck && pnpm check-deps && pnpm loc
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for the rules, [docs/roadmap.md](docs/roadmap.md) for what is open and what was tried, and
[docs/decisions](docs/decisions) for why things are as they are.

## License

[MIT](LICENSE)
