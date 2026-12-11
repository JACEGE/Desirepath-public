# desirepath

Standalone browser agent on Playwright that replays known routes from a navigation graph without a model, and only asks a ranker or LLM when something is unknown. See [docs/PLAN.md](docs/PLAN.md).

## Development

Requires Node >= 22.18 and pnpm.

```sh
pnpm install
pnpm lint && pnpm typecheck && pnpm test && pnpm check-deps
```

Packages: `core`, `perception`, `vision`, `memory`, `decision`, `agent`, `bench`.

## License

MIT
