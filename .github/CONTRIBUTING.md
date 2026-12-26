# Contributing
Thanks for wanting to contribute to `@guardhq/chalk`! Bug fixes, docs changes, and new ideas are all welcome.

If you have a question, ask in the [support server](https://discord.gg/invite/vamQMmYBNN). For bugs and feature requests, open an [issue on GitHub](https://github.com/guardhq/chalk/issues).


## Getting Started
You need Node.js 22.13+ and pnpm 11.
```bash
git clone https://github.com/guardhq/chalk.git
cd chalk
pnpm install
```

### Available Scripts
| Command              | Description                                                |
| -------------------- | ---------------------------------------------------------- |
| `pnpm build`         | Builds `src/` into `build/` (ESM, CommonJS, and types).    |
| `pnpm typecheck`     | Type checks `src/` and `tests/`, including the type tests. |
| `pnpm lint`          | Runs ESLint.                                               |
| `pnpm test`          | Builds and runs the unit tests.                            |
| `pnpm check:package` | Checks the package can be imported from ESM and CommonJS.  |
| `pnpm dev`           | Runs a demo of every feature straight from `src/`.         |
| `pnpm bench`         | Builds and measures the speed next to Pino.                |

Run the type checker, linter, and tests before you open a pull request.


### Testing Webhooks
To see the demo's logs in Discord too, add a webhook URL to a `.env` file in the project root:
```env
WEBHOOK_URL=https://discord.com/api/webhooks/...
```


## Project Structure
```bash
src/
├── core/        # Logger, shared core, scopes, entries, levels, and errors
├── formatters/  # Pretty, JSON, and Discord embed formatters
├── transports/  # Console, file, webhook, and dedupe transports
├── utils/       # Colors, timestamps, JSON, value formatting, and buffering
└── types.ts     # Public types, including the Transport interface

tests/
├── unit/        # Unit tests using node:test, run against the build
├── types/       # Type tests checked by pnpm typecheck
└── index.ts     # Demo entry point used by pnpm dev

bench/           # Benchmark scripts used by pnpm bench
```


## Guidelines
- **Never break the app:** Check options when the logger is created, and throw a `ChalkError` if they're wrong. After that nothing may throw: report problems with `process.emitWarning()`, never `console`.
- **Never lose logs:** Anything that's buffered must be written by `flushSync()`, which runs on `fatal()` and when the process exits.
- **Keep it fast:** Run `pnpm bench` before and after changing anything that runs for each log. Work out what you can once per scope, and cache it.
- **Test your changes:** Add a test for every bug fix and new behavior. The helpers in `tests/unit/helpers.js` cover most needs.
- **Update the docs:** Change `README.md` and `CHANGELOG.md` with the code, and explain how to migrate from breaking changes.


## Pull Requests
- Branch off `master` and keep each PR focused on one change.
- Run the checks before you push:
  ```bash
  pnpm typecheck && pnpm lint && pnpm test
  ```
- Fill in the PR template, and explain what changed and why.
