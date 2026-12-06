#!/usr/bin/env bash
# Works an ultrakanban board with Claude Code for as long as you leave it running, one `claude -p` at a time.
# Several of these loops can work one board together, each in its own checkout (see docs/agents.md, "Parallel runs").
#
# The loop (the board's agent, named AGENT) claims tickets from the todo column and starts a run for each, as
# AGENT/MODEL/EFFORT, then starts more runs as feedback arrives (comments, reviews, failing CI, merge conflicts, an
# approved plan), checking and heartbeating the ticket while a run goes, and pausing when Claude usage runs out.
# How it behaves is told in docs/agents.md#running-agents-unattended (the "What the
# loop does" section in particular); the functions in scripts/agent-loop/*.sh say the details in their own comments.
#
# Run it from the repository the tickets are about, with the ultrakanban skill installed and gh authenticated (no gh
# for a board with a local repository, localRepoPath: it then reads nothing from GitHub, and its runs push their
# branches to origin and open local pull requests on the board):
#
#   KANBAN=http://localhost:4317 BOARD=<board id> scripts/agent-loop.sh
#
# Optional settings (environment variables):
#   AGENT               name of the board's agent; its workers claim tickets as AGENT/MODEL/EFFORT (default: claude)
#   MODEL               Claude model the workers run, an alias or a full name such as claude-opus-5-5, or one that
#                       the endpoint in ANTHROPIC_BASE_URL serves instead, such as qwen3-coder:30b (see docs/agents.md;
#                       default: opus)
#   EFFORT              effort level the workers run at unless the ticket sets its own: low, medium, high, xhigh
#                       or max (default: medium)
#   TODO_COLUMN         column to take new tickets from (default: Todo)
#   BACKLOG_COLUMN      column to take new tickets from when the todo column has none, the board's agentBacklog
#                       setting is on and the in-progress column holds fewer than CLAIM_LIMIT of the agent's tickets
#                       (others' don't count) (default: Backlog)
#   IN_PROGRESS_COLUMN  column to move claimed tickets to (default: In progress)
#   CANCELLED_COLUMN    column for tickets whose pull request was closed without merging (default: Cancelled)
#   IDLE_SECONDS        wait between rounds when there is nothing to do (default: 300); the board can cut it short
#   TICKET_TIMEOUT      stop a run that takes longer than this, as accepted by timeout(1) (default: 4h)
#   TICKET_KILL_AFTER   seconds between timeout's TERM and KILL for a run that keeps going past TICKET_TIMEOUT
#                       (timeout -k) (default: 30)
#   TICKET_CHECK_SECONDS  how often a run's ticket is checked for having been taken away from the agent or for a
#                       request to stop the run, and a heartbeat sent for it; keep it well under 10 minutes (default: 30)
#   RUN_STEP_SECONDS    how often a run's latest tool call and its tool calls so far are read from its output and,
#                       when they changed, sent to the board as the run's step and steps, so the ticket shows what the
#                       run does as it goes; 0 shows only what the run is for (working the ticket, or the feedback it
#                       answers) (default: 10)
#   INHIBIT_SLEEP       1 keeps the machine from suspending or going idle while a run is going (a systemd-logind
#                       inhibitor lock, where systemd-inhibit is available), 0 doesn't (default: 1)
#   RUN_SCOPE           1 starts each run in a systemd scope of its own, where systemd-run can, so that everything it
#                       started is stopped when it ends; 0 stops only what still has the run's marker (default: 1)
#   RETRY_SECONDS       wait before retrying a failed run, doubled after each failure (default: 600)
#   USAGE_CHECK_SECONDS how often, while out of Claude usage, the board's usage report is read to see whether it is
#                       back before the time claude's limit message gave (default: 60)
#   MAX_ATTEMPTS        failed runs in a row before waiting for new feedback (default: 3)
#   MAX_CI_RUNS         runs in a row started only by failing CI, with no human feedback between (default: 2)
#   PR_RECHECK_SECONDS  longest the loop goes on using what it last read of an open pull request (its comments, reviews,
#                       inline comments and checks) while the pull request looks unchanged: same updatedAt and head
#                       commit, and no checks still running. Each round lists the open pull requests with one call per
#                       repository and reads GitHub again only for the ones that changed; this catches what doesn't
#                       change updatedAt, such as a re-run check (default: 600)
#   MAX_CONFLICT_RUNS   runs in a row started only by merge conflicts, with no human feedback between (default: 2)
#   CLAIM_LIMIT         most new tickets claimed whose first run hasn't finished yet (it is going, failed or stopped),
#                       across the loops sharing STATE_DIR: no loop claims another while that many are pending, so
#                       runs that fail right away don't drag the whole todo column into progress (default: 1;
#                       agent-board.sh sets it to the board's agentConcurrency)
#   SKIP_PERMISSIONS    1 passes --dangerously-skip-permissions to claude, 0 doesn't (default: 1)
#   STRICT_MCP          1 passes --strict-mcp-config to claude, so runs load no MCP servers (the account's connectors,
#                       plugins' or the repository's) except those given with --mcp-config in CLAUDE_ARGS: their tools
#                       and instructions are sent with every request of a run. 0 loads them as usual (default: 1)
#   DISALLOWED_TOOLS    Claude Code tools the runs don't get, separated by spaces: every tool's definition is sent with
#                       each request of a run, and a run started by the loop has no use for these. Empty gives the runs
#                       every tool (default: ScheduleWakeup CronCreate CronDelete CronList RemoteTrigger
#                       PushNotification ListAgents SendMessage EnterWorktree ExitWorktree DesignSync)
#   CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS, BASH_MAX_OUTPUT_LENGTH
#                       the most tokens of a file one Read returns to a run, and the most characters of a command's
#                       output it sees: whatever a run reads is sent again with each of its later requests, so a big
#                       read costs many times its size (default: 10000 and 15000; Claude Code's own are 25000 and 30000)
#   DOCKER              command that runs the containers of a board or ticket with agentDocker on (default: docker,
#                       or podman when docker isn't installed; podman works as it is, rootless or not)
#   DOCKER_IMAGE        image those runs use: it needs claude, git and gh, and whatever the repository's builds and
#                       tests need. The default, ultrakanban-agent, is built from run.sh's DOCKERFILE (Node.js, claude,
#                       git, gh, jq, curl) the first time a run needs it (default: ultrakanban-agent)
#   DOCKER_ARGS         extra arguments for docker run, separated by spaces, e.g. --memory 8g --cpus 4
#   CLAUDE_ARGS         extra arguments for claude; set the model and effort with MODEL and EFFORT, not here
#   AGENT_API_KEY       a Claude API key (Claude Console) runs go on once Claude usage runs out, when the board allows
#                       it (Overview → Claude usage, "When usage runs out"): passed to those runs only, as
#                       ANTHROPIC_API_KEY, with the board's spending cap (--max-budget-usd). Never sent to the board
#   STATE_DIR           where watermarks are kept (default: $XDG_STATE_HOME/ultrakanban-agent-loop/BOARD-AGENT)
#   AGENT_LOOP_CLEAN    1 when running in a dedicated clone: before each run the loop fetches, discards local
#                       changes and checks out the default branch (or the pull request's branch for feedback runs).
#                       agent-board.sh sets it. Leave it unset in a working copy of your own.
#   MAX_BUILD_GB        with AGENT_LOOP_CLEAN=1, the most GB of ignored files (build output such as target/ or
#                       node_modules/) a checkout keeps between runs; over it, they are all removed before the next
#                       run, which then builds from scratch. 0 never removes them (default: 20)
#   CONFLICTS_ONLY      1 makes this a conflict loop (see "Parallel conflict fixes" in docs/agents.md), 0 doesn't (default: 0)
#   LOOP_ID             label for this loop's log lines when several loops work the board (agent-board.sh numbers them)
#   WATCH_FILES         files separated by ":"; when one of them changes, the loop exits with status 75 before its next
#                       run, so it can be started again with the new version (agent-board.sh sets it to the installed
#                       scripts and skill)
#
# Requires curl, jq, gh (except for a board with a local repository), timeout (coreutils), flock and uuidgen
# (util-linux) and claude. Logs go to stdout. Stop it with Ctrl-C or SIGTERM.

set -uo pipefail

: "${KANBAN:?set KANBAN to the board server, e.g. http://localhost:4317}"
: "${BOARD:?set BOARD to the board id}"
AGENT=${AGENT:-claude}
MODEL=${MODEL:-opus}
EFFORT=${EFFORT:-medium}
WORKER="$AGENT/$MODEL/$EFFORT"
# The model, effort and name of the run being prepared; use_worker sets them per ticket.
model=$MODEL
effort=$EFFORT
worker=$WORKER
LOOP_ACTOR="$AGENT-loop"
MARKER="<!-- ultrakanban:$AGENT -->"
TODO_COLUMN=${TODO_COLUMN:-Todo}
BACKLOG_COLUMN=${BACKLOG_COLUMN:-Backlog}
IN_PROGRESS_COLUMN=${IN_PROGRESS_COLUMN:-In progress}
CANCELLED_COLUMN=${CANCELLED_COLUMN:-Cancelled}
IDLE_SECONDS=${IDLE_SECONDS:-300}
TICKET_TIMEOUT=${TICKET_TIMEOUT:-4h}
TICKET_CHECK_SECONDS=${TICKET_CHECK_SECONDS:-30}
RUN_STEP_SECONDS=${RUN_STEP_SECONDS:-10}
INHIBIT_SLEEP=${INHIBIT_SLEEP:-1}
RUN_SCOPE=${RUN_SCOPE:-1}
RETRY_SECONDS=${RETRY_SECONDS:-600}
USAGE_CHECK_SECONDS=${USAGE_CHECK_SECONDS:-60}
MAX_ATTEMPTS=${MAX_ATTEMPTS:-3}
MAX_CI_RUNS=${MAX_CI_RUNS:-2}
PR_RECHECK_SECONDS=${PR_RECHECK_SECONDS:-600}
MAX_CONFLICT_RUNS=${MAX_CONFLICT_RUNS:-2}
MAX_BUILD_GB=${MAX_BUILD_GB:-20}
CLAIM_LIMIT=${CLAIM_LIMIT:-1}
CONFLICTS_ONLY=${CONFLICTS_ONLY:-0}
# Check output or annotations that mean CI itself didn't run, not that the code failed.
INFRA_PATTERN='billing|spending limit|payments have failed|account is locked|account has been locked'
INFRA_PATTERN+='|was not started|minutes quota|exceeded .*(minutes|quota)'
# What claude prints when the account is out of Claude usage, e.g. "You've hit your session limit · resets 2:50pm
# (America/New_York)".
USAGE_LIMIT_PATTERN="hit your [a-z -]*limit|usage limit|limit reached|out of (extra )?usage"
# What claude prints when a run on the API key (AGENT_API_KEY) is out of API credits.
API_CREDIT_PATTERN="credit balance is too low|insufficient credit"
STATE_DIR=${STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/ultrakanban-agent-loop/$BOARD-${AGENT//\//_}}
read -r -a claude_args <<<"${CLAUDE_ARGS:-}"
if [[ ${SKIP_PERMISSIONS:-1} == 1 ]]; then
  claude_args+=(--dangerously-skip-permissions)
fi
if [[ ${STRICT_MCP:-1} == 1 ]]; then
  claude_args+=(--strict-mcp-config)
fi
DISALLOWED_TOOLS=${DISALLOWED_TOOLS-ScheduleWakeup CronCreate CronDelete CronList RemoteTrigger PushNotification \
ListAgents SendMessage EnterWorktree ExitWorktree DesignSync}
read -r -a disallowed <<<"$DISALLOWED_TOOLS"
if ((${#disallowed[@]})); then
  claude_args+=(--disallowedTools "$(IFS=,; echo "${disallowed[*]}")")
fi
if [[ -z ${DOCKER:-} ]]; then
  DOCKER=docker
  command -v docker >/dev/null || ! command -v podman >/dev/null || DOCKER=podman
fi
DOCKER_IMAGE=${DOCKER_IMAGE:-ultrakanban-agent}
export CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS=${CLAUDE_CODE_FILE_READ_MAX_OUTPUT_TOKENS:-10000}
export BASH_MAX_OUTPUT_LENGTH=${BASH_MAX_OUTPUT_LENGTH:-15000}
mkdir -p "$STATE_DIR/github" || exit 1

# The rest of the loop is split into parts by what they do, so that changing one means reading only that part.
parts=$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/agent-loop
for part in triage board ci checkout run tickets; do
  [[ -r $parts/$part.sh ]] || { echo "agent-loop: $parts/$part.sh is missing" >&2; exit 1; }
  # shellcheck source=/dev/null
  . "$parts/$part.sh"
done

# Waits the given number of seconds in the background, so a signal ends the wait at once.
pause() {
  sleep "$1" &
  sleeper=$!
  wait "$sleeper"
  sleeper=
}

# Where wake-ups are recorded: a file that exists when the board woke the loop up since idle last looked. A listener
# runs for the whole life of the loop, so a wake-up that arrives during triage or a run is kept, not lost.
WAKE_FILE=$STATE_DIR/wake.$$

# Reads the board's event stream and sets the wake flag on each `wake` event (sent for a person's feedback on a ticket
# the agent holds, and by buttons such as the review column's "fix conflicts"). Reconnects when the stream ends.
listen_for_wakes() {
  local line
  while true; do
    while IFS= read -r line; do
      [[ $line == 'event: wake' ]] && : >"$WAKE_FILE"
    done < <(exec curl -sfN "$KANBAN/api/events?board=$BOARD" 2>/dev/null)
    sleep 5
  done
}

# Waits the given number of seconds, or less when the wake flag is set (or gets set meanwhile); clears the flag, and
# doesn't wait at all when it was already set. Waits them out anyway if the stream can't be read.
idle() {
  local end=$((SECONDS + $1))
  while ((SECONDS < end)); do
    if [[ -e $WAKE_FILE ]]; then
      rm -f "$WAKE_FILE"
      log "woken up from the board"
      return
    fi
    pause 1
  done
}

# Stops the wake listener, if it runs: its curl first, which would otherwise go on reading the stream.
stop_listener() {
  [[ -n $listener ]] || return 0
  pkill -P "$listener" 2>/dev/null
  kill "$listener" 2>/dev/null
  listener=
  rm -f "$WAKE_FILE"
}

sleeper=
listener=
# Set when Claude usage runs out: no run starts before this time (seconds since the epoch). Kept in PAUSE_FILE, so
# the other loops working the board wait too.
paused_until=0
# Set while a run goes on the agents' API key, Claude usage having run out: what it may spend (see use_api_key).
api_key_budget=
# The pending claims last reported as holding back claim_next, so the log says it once rather than every round.
claim_held=
# Set while the usage reserve holds back claim_next, so the log says it once rather than every round.
reserve_held=
# The tickets waiting for their model's own usage (see model_pause_file), with until when, so the log says it once.
declare -A model_held=()
# In a conflict loop, the ticket it last ran: its new human feedback is this loop's to handle (see handle_feedback).
followup=
# The GitHub account the agent posts from, once read (see read_pr_feedback).
gh_login=
# The run in progress and the process watching its ticket (see run_claude), if any.
running=
watcher=
# Set by the trap: a run in progress is stopped, then run_claude ends and records it as loop_stopped (end_run,
# stop_leftovers, record_run), and run_on_ticket keeps when it ran (the state's runs) before the loop exits.
stopping=
trap 'log "stopped"; stop_listener; kill $sleeper $watcher 2>/dev/null
  if [[ -n $running ]]; then stopping=1; kill $running 2>/dev/null; else exit 0; fi' INT TERM
# However the loop exits (a signal, its scripts being updated, an error), the listener goes with it.
trap stop_listener EXIT

# `agent-loop.sh save-work` only keeps the work of an unfinished run in the current checkout (see save_work):
# agent-board.sh does this before it removes a worktree.
if [[ ${1:-} == save-work ]]; then
  save_work
  exit
fi

check_scopes
rm -f "$WAKE_FILE"
listen_for_wakes &
listener=$!

# The files in WATCH_FILES as they are now, to tell when one of them is replaced or changed.
watched() {
  local files file
  IFS=: read -r -a files <<<"${WATCH_FILES:-}"
  for file in ${files[@]+"${files[@]}"}; do
    stat -c '%n %i %Y %s' "$file" 2>/dev/null || printf '%s missing\n' "$file"
  done
}
watching=$(watched)

if [[ $CONFLICTS_ONLY == 1 ]]; then
  log "fixing the merge conflicts of $AGENT's pull requests on board $BOARD as $WORKER (or with the model and effort a \
ticket asks for)"
else
  log "working board $BOARD as $AGENT, claiming tickets as $WORKER (or with the model and effort a ticket asks for)"
fi
# A run stopped along with the loop left its work here; keep it now, so whichever loop resumes the ticket gets it back.
if [[ ${AGENT_LOOP_CLEAN:-0} == 1 ]]; then save_work; fi
while true; do
  # Waits out a usage-limit pause a little at a time, to resume as soon as usage is back.
  if paused && ! usage_back; then
    left=$((paused_until - $(date +%s)))
    pause "$((left < USAGE_CHECK_SECONDS ? left : USAGE_CHECK_SECONDS))"
    continue
  fi
  if [[ $(watched) != "$watching" ]]; then
    log "the agent scripts were updated; stopping to start again with the new ones"
    exit 75
  fi
  lift_model_pauses
  refresh_board
  clear_requested_build_output
  handle_feedback || claim_next || idle "$IDLE_SECONDS"
done
