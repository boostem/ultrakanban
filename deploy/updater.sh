#!/usr/bin/env bash
# The updater container (docker compose --profile updater, deploy/updater.Dockerfile): updates ultrakanban when someone
# asks for it in the app (the update button in the header) where no agent supervisor on the machine does, because there
# are no systemd user services: Windows and macOS with Docker Desktop, Linux without systemd. It does what the
# supervisor's check_in and update_board do (scripts/agent-supervisor.sh), with the same scripts/app-update.sh: every
# POLL_SECONDS it checks in with the checkout's version and how many commits it is behind origin (fetched every
# UPDATE_FETCH_SECONDS), and when an update has been asked for it moves the checkout to origin's default branch (keeping
# its local changes in a stash and commits of its own on a backup branch), then rebuilds and restarts the compose
# project's running containers with the compose files they were started with (e.g. deploy/compose.gpu.yml), its own
# part, and reports how it went.
#
# The checkout is mounted at /repo and the Docker socket at /var/run/docker.sock. It runs from the checkout and starts
# again after an update, so it always runs the version it pulled; its own container isn't rebuilt (that would stop it
# mid-update), so run the `up` command yourself when deploy/updater.Dockerfile changes.

set -uo pipefail

KANBAN=${KANBAN:-http://app:4317}
POLL_SECONDS=${POLL_SECONDS:-30}
UPDATE_FETCH_SECONDS=${UPDATE_FETCH_SECONDS:-900}
REPO=${REPO:-/repo}
self=$(readlink -f "$0")

# git in the checkout, as the checkout's owner so the files it pulls aren't root's.
owner=$(stat -c %u:%g "$REPO")
update_git=(su-exec "$owner" env HOME=/tmp GIT_TERMINAL_PROMPT=0 git -C "$REPO")
git() { "${update_git[@]}" "$@"; }

# Checking in, moving the checkout and reporting, shared with the agent supervisor.
# shellcheck source=../scripts/app-update.sh
source "$REPO/scripts/app-update.sh" || exit 1
update_actor=updater
last_fetch=
interrupted=1

# The docker compose command for this container's project: its name, the checkout, and the compose files it was started
# with, mapped from their paths on the host (labels on this container) to the checkout's mount. Sets update_board's
# compose, project and service, or error.
compose_command() {
  local labels dir file files
  labels=$(docker inspect --format '{{json .Config.Labels}}' "$HOSTNAME" 2>&1) || {
    error="couldn't inspect this container: $(tail -c 500 <<<"$labels")"
    return 1
  }
  project=$(jq -r '."com.docker.compose.project" // empty' <<<"$labels")
  service=$(jq -r '."com.docker.compose.service" // empty' <<<"$labels")
  dir=$(jq -r '."com.docker.compose.project.working_dir" // empty' <<<"$labels")
  [[ -n $project && -n $dir ]] || {
    error="this container wasn't started with docker compose"
    return 1
  }
  compose=(docker compose -p "$project" --project-directory "$REPO")
  IFS=, read -ra files <<<"$(jq -r '."com.docker.compose.project.config_files" // empty' <<<"$labels")"
  for file in "${files[@]}"; do
    if [[ $file != "$dir"[/\\]* ]]; then
      error="the board was started with $file, which isn't in the checkout ($dir)"
      return 1
    fi
    file=${file#"$dir"}
    compose+=(-f "$REPO${file//\\//}")
  done
}

# Moves the checkout to origin's default branch, whatever it had checked out, then rebuilds and restarts the board on
# it: `update_board <branch>`. It keeps what that would drop (see keep_local_work), and says where.
update_board() {
  local branch=$1 output error project service compose services commit kept=
  update_checkout || return 0

  if ! compose_command; then
    update_failed "Moved to $(git log -1 --format='%h %s'), but $error, so restart the board yourself."
    return
  fi
  # The containers running now, except this one.
  mapfile -t services < <(docker ps --filter "label=com.docker.compose.project=$project" \
    --format '{{.Label "com.docker.compose.service"}}' | grep -vxF "$service" | sort -u)
  echo "rebuilding and restarting ${services[*]}"
  # ULTRAKANBAN_COMMIT: the commit the app is built from, so the app and finish_update can tell it runs this one.
  commit=$(git rev-parse HEAD)
  if ! output=$(ULTRAKANBAN_COMMIT=$commit "${compose[@]}" up -d --build "${services[@]}" 2>&1); then
    update_failed "Rebuilding the board failed: $(tail -c 1500 <<<"$output")"
    return
  fi
  finish_update "$commit" "docker compose up -d --force-recreate" || return
  echo "restarting with the new deploy/updater.sh"
  exec bash "$self"
}

echo "updating ultrakanban in $REPO when asked for it at $KANBAN"
while true; do
  check_in_update "The updater"
  sleep "$POLL_SECONDS"
done
