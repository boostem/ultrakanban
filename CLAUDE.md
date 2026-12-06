# ultrakanban

Kanban board with an HTTP API for coding agents. Hono + SQLite server, React + Vite UI, bash agent loop.

## Where things are

- `shared/domain.ts` types and constants (agent defaults), `shared/schemas.ts` request validation (zod)
- `server/routes/*.ts` API routes, `server/store/*.ts` database queries, `server/db.ts` schema and migrations
  (append new ones at the end)
- `server/*.test.ts` API and store tests by area (tickets, pull requests, overview, merge queue, attachments), most
  built on `server/test-app.ts` (the app with a fake GitHub); `src/lib/*.test.ts` unit tests of UI logic
- `src/pages`, `src/components/<area>`, `src/lib` UI; `src/components/ui` are shadcn components
- `scripts/agent-loop.sh` the agent loop's settings and main loop; the rest of it is in `scripts/agent-loop/`
  (`triage` jq, `board` helpers, `ci`, `checkout`, `run` for claude runs and the prompt, `tickets` for claiming and
  feedback). `agent-board.sh` and `agent-supervisor.sh` run the loops as services. `app-update.sh` the app's update
  button, shared by `agent-supervisor.sh` and `deploy/updater.sh`. `setup.sh` sets up a fresh clone.
  `scripts/tests/` the loop's shell tests.
- `docs/API.md` API reference (large, and served whole at `GET /api`: grep for the section you need), `README.md` install, `docs/agents.md` agent loop docs, `docs/running.md` running the board
- `.claude/skills/ultrakanban/SKILL.md` the skill agents follow

## Checks

`npm test`, `npm run typecheck`, `npm run lint`, `npm run format:check`; `bash -n` for scripts. `npm test` also runs
the agent loop's shell tests, `scripts/tests/*-test.sh` (skipped without jq; run one alone with `bash <script>`).
