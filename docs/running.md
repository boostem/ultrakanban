# Running the board

## Running with Docker

```sh
cp .env.example .env          # optional: set GITHUB_TOKEN (gh auth token), or add one on the Setup page
docker compose up -d --build  # http://localhost:4317
```

nginx serves the app on `ULTRAKANBAN_PORT` (4317 by default) and both containers restart automatically,
including after a reboot. The database and attachments live in the `ultrakanban-data` volume.

```sh
docker compose logs -f app                            # logs
docker compose cp app:/app/data ./backup             # back up the database and attachments
docker compose down && docker compose up -d --build  # update after pulling changes (or the update button, see Updating)

# Move an existing local board into the container
docker compose stop app
docker compose cp ./data/ultrakanban.db app:/app/data/
docker compose cp ./data/attachments app:/app/data/
docker compose start app
```

Changes to `deploy/nginx.conf` take effect after `docker compose up -d --build` (or an update), since it is built into
the nginx image. To update the board, see [Updating](#updating).

There is no authentication, so only publish it on a network you trust. Anyone who can reach it can do what the board
can, and that includes pointing a board's local repository path at any git repository the server can see, then reading
its diffs and merging its branches. In Docker that is any repository in the home directory it mounts
(`ULTRAKANBAN_HOME`): the image trusts every repository whoever owns it (`safe.directory`), so that local repositories
work. To put it on the internet, terminate TLS in front of nginx (or add a `listen 443 ssl` server block with your
certificates in `deploy/nginx.conf`).

## Updating

The update button in the header shows once something can act on it: the agent services on Linux (the supervisor that
`scripts/install-services.sh` installs), or elsewhere the **updater container**,
`docker compose --profile updater up -d --build`, which `scripts/setup.sh` starts with docker compose where there are no
systemd user services. It shows the version the board runs and how many commits it is behind origin (fetched every 15
minutes).

**Update & restart** moves this checkout to origin's default branch, whatever it has checked out
(`git checkout -B main origin/main`), rebuilds and restarts the board and installs the new agent scripts:

- **Agent services (Linux):** the supervisor does it, rebuilding the board with
  `compose up -d --build --force-recreate` as `ultrakanban.service` runs it; each agent loop switches to the new
  scripts before its next run. To keep everything running while you are logged out, also run `loginctl enable-linger`.
- **Updater container** ([`deploy/updater.sh`](../deploy/updater.sh)): it mounts the checkout and the Docker socket.
  When someone asks for an update it moves the checkout the same way as the supervisor and runs
  `docker compose up -d --build` on the containers that run (the board, nginx and the agents), with the compose files
  they were started with, so `deploy/compose.gpu.yml` stays. Agent runs stopped by the restart are picked up again. It
  doesn't rebuild its own container: run the `up` command yourself when `deploy/updater.Dockerfile` changes. Logs:
  `docker compose logs -f updater`.

Nothing is lost on the way, and there are no merge conflicts to resolve: the checkout's local changes go into a git
stash and commits of its own that aren't on origin onto a branch `ultrakanban-backup-<time>`, and the update says
which. The board is built with the checkout's commit (`ULTRAKANBAN_COMMIT`), so the button also says when the board
runs an older build than the checkout, and the update fails if the restarted board doesn't run the commit it built.

Without the button: `git pull`, then run the command you started the board with again (`scripts/setup.sh`, or
`docker compose down && docker compose up -d --build`; add the `--profile` flags you use). See
[Running agents unattended](agents.md#running-agents-unattended) for the services and the containers.

## Without Docker

For development, or to run it without Docker. Requires Node.js 22.13+.

```sh
npm install
npm run dev          # http://localhost:5173 (API on :4317)
```

Production:

```sh
npm run build
npm start            # http://127.0.0.1:4317 serves the app and the API
```

| Variable                  | Default                   | Purpose                                                                                                                                                                     |
| ------------------------- | ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PORT`                    | `4317`                    | API / app port                                                                                                                                                              |
| `HOST`                    | `127.0.0.1`               | Bind address. Use `0.0.0.0` to reach it from your phone on LAN                                                                                                              |
| `ULTRAKANBAN_DB`          | `data/ultrakanban.db`     | SQLite database file (`:memory:` for throwaway)                                                                                                                             |
| `ULTRAKANBAN_ATTACHMENTS` | next to the database      | Directory for uploaded attachment files                                                                                                                                     |
| `GITHUB_TOKEN`            | `gh auth token`           | Token for checking pull requests (private repos need `repo` read access) and creating repositories (`repo` scope). One set on the Setup page takes precedence               |
| `TYPESAFE_API_KEY`        |                           | Optional TypeSafe AI key for routing tickets with Jev ([docs/JEV.md](JEV.md)). One set in the environment takes precedence over one on the Setup page.                      |
| `TYPESAFE_API_BASE`       | `https://api.typesafe.ai` | Where TypeSafe is reached; set it to use a LiteLLM or other proxy                                                                                                           |
| `GITHUB_SYNC_INTERVAL`    | `60`                      | Seconds between pull request checks                                                                                                                                         |
| `ULTRAKANBAN_URL`         |                           | Address people open the app at, e.g. `http://kanban.lan:4317`; notifications link to the ticket there                                                                       |
| `ULTRAKANBAN_HOME`        | home directory            | What `~/` in a board's local repository path stands for. In Docker, your home directory, which the container mounts at the same path (`scripts/setup.sh` puts it in `.env`) |

## Development

```sh
npm test             # API integration tests (node:test)
npm run typecheck
npm run lint
npm run format
```

The source layout is in [`CLAUDE.md`](../CLAUDE.md) under "Where things are". The shadcn CLI is not a dependency:
add a shadcn/ui component with `npx shadcn@latest add <name>`, configured by `components.json`.
