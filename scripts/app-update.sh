# shellcheck shell=bash
# How ultrakanban updates itself when someone asks for it in the app (the update button in the header), shared by the
# two scripts that do it, which source this file: scripts/agent-supervisor.sh on machines with systemd user services,
# and deploy/updater.sh in the updater container elsewhere. Only their way to rebuild and restart the board differs.
#
# The sourcing script sets, before calling these:
#   update_actor   the X-Actor of its reports
#   update_git     the git command for the checkout, as an array of commands (no shell functions, so timeout can run
#                  it), e.g. (env GIT_TERMINAL_PROMPT=0 git -C /path/to/checkout)
#   last_fetch     empty at first (when it last fetched origin), and interrupted=1 (an update it was doing when it
#                  stopped is reported failed at the first check-in): not set here, as the supervisor sources this file
#                  again every poll
# and defines `update_board <branch>`, which calls update_checkout, rebuilds and restarts the board its own way, then
# calls finish_update. update_board's locals branch and kept are used by the functions it calls here.

# Posts to the board's update status (see reportAppUpdateSchema): `report <json>`. Prints the status it answers with.
report() {
  curl -sf -X POST "$KANBAN/api/system/update/status" -H 'Content-Type: application/json' \
    -H "X-Actor: $update_actor" -d "$1"
}

# The checkout's version and commit, and how far its default branch is behind and ahead of origin, as report fields:
# `checkout_state <branch>`.
checkout_state() {
  local branch=$1 behind ahead
  behind=$("${update_git[@]}" rev-list --count "$branch..origin/$branch" 2>/dev/null) || behind=null
  ahead=$("${update_git[@]}" rev-list --count "origin/$branch..$branch" 2>/dev/null) || ahead=null
  jq -nc --arg version "$("${update_git[@]}" log -1 --format='%h %s' 2>/dev/null)" --argjson behind "$behind" \
    --argjson ahead "$ahead" --arg commit "$("${update_git[@]}" rev-parse HEAD 2>/dev/null)" \
    '{version: (if $version == "" then null else $version end), behind: $behind, ahead: $ahead,
      commit: (if $commit == "" then null else $commit end)}'
}

# Checks in with the board with the checkout's state, fetching origin every UPDATE_FETCH_SECONDS, and updates it
# (update_board) when someone has asked for that: `check_in_update <who>`, who being what the report says stopped during
# an update.
check_in_update() {
  local who=$1 branch status
  branch=$("${update_git[@]}" symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null) || branch=origin/main
  branch=${branch#origin/}
  if [[ -z $last_fetch ]] || ((SECONDS - last_fetch >= UPDATE_FETCH_SECONDS)); then
    timeout 60 "${update_git[@]}" fetch --quiet origin "$branch" 2>/dev/null
    last_fetch=$SECONDS
  fi
  status=$(report "$(checkout_state "$branch")") || return 0
  # An update this script was doing when it stopped (it doesn't restart itself until it has reported on one).
  if [[ -n $interrupted && $(jq -r .state <<<"$status") == running ]]; then
    report "$(jq -nc --arg message "$who stopped during the update. Ask for it again." \
      '{state: "failed", message: $message}')" >/dev/null
  fi
  interrupted=
  [[ $(jq -r .state <<<"$status") == requested ]] && update_board "$branch"
}

# Reports the update failed, with what keep_local_work kept: `update_failed <message>`.
update_failed() {
  echo "update failed: $1"
  report "$(jq -nc --arg message "$1${kept:+ Kept $kept.}" --argjson fields "$(checkout_state "$branch")" \
    '$fields + {state: "failed", message: $message}')" >/dev/null
}

# Before update_checkout moves the checkout to origin's branch, keeps what that would drop: local changes in a git
# stash, and commits that would be on no branch any more (the default branch's own, or a detached HEAD's) on a backup
# branch. Adds where to update_board's kept.
keep_local_work() {
  local stamp output count identity=()
  stamp=$(date -u +%Y%m%d-%H%M%S)
  # The stash commit needs an author (the updater runs git with HOME=/tmp, so only the checkout's own config has one).
  "${update_git[@]}" config user.email >/dev/null ||
    identity=(-c user.name=ultrakanban-updater -c user.email=updater@ultrakanban.invalid)
  if [[ -n $("${update_git[@]}" status --porcelain --untracked-files=no) ]]; then
    if ! output=$("${update_git[@]}" ${identity[@]+"${identity[@]}"} stash push --quiet \
      --message "ultrakanban update $stamp" 2>&1); then
      update_failed "Couldn't stash the checkout's local changes: $(tail -c 1500 <<<"$output")"
      return 1
    fi
    kept+="${kept:+, and }its local changes in the git stash \"ultrakanban update $stamp\""
  fi
  count=$("${update_git[@]}" rev-list --count "origin/$branch..refs/heads/$branch" 2>/dev/null) || count=0
  if ((count > 0)); then
    "${update_git[@]}" branch "ultrakanban-backup-$stamp" "refs/heads/$branch" || {
      update_failed "Couldn't keep $branch's own commits on the branch ultrakanban-backup-$stamp."
      return 1
    }
    kept+="${kept:+, and }$count commit(s) of $branch's own on the branch ultrakanban-backup-$stamp"
  fi
  "${update_git[@]}" symbolic-ref --quiet HEAD >/dev/null && return
  count=$("${update_git[@]}" rev-list --count HEAD --not --branches --remotes 2>/dev/null) || count=0
  if ((count > 0)); then
    "${update_git[@]}" branch "ultrakanban-backup-$stamp-detached" HEAD || {
      update_failed "Couldn't keep the detached HEAD's commits on the branch ultrakanban-backup-$stamp-detached."
      return 1
    }
    kept+="${kept:+, and }the detached HEAD's $count commit(s) on the branch ultrakanban-backup-$stamp-detached"
  fi
}

# Takes the update request and moves the checkout to origin's default branch, whatever it had checked out, keeping what
# that would drop (see keep_local_work): `update_checkout [<checkout, for the messages>]`. Fails, having reported why,
# when it didn't move it; taking the request fails when it was withdrawn meanwhile, which needs no report.
update_checkout() {
  local output
  report "$(jq -nc --arg message "Updating ${1:+$1 }to origin/$branch" '{state: "running", message: $message}')" \
    >/dev/null || return 1
  echo "updating ultrakanban: moving ${1:+$1 }to origin/$branch"
  if ! output=$(timeout 300 "${update_git[@]}" fetch --quiet origin "$branch" 2>&1); then
    update_failed "git fetch origin $branch failed: $(tail -c 1500 <<<"$output")"
    return 1
  fi
  last_fetch=$SECONDS
  keep_local_work || return 1
  if ! output=$("${update_git[@]}" checkout --quiet -B "$branch" "origin/$branch" 2>&1); then
    update_failed "git checkout -B $branch origin/$branch failed: $(tail -c 1500 <<<"$output")"
    return 1
  fi
}

# After update_board rebuilt and restarted the board on commit, waits for it to answer again, so the report gets
# through, and reports how the update went: `finish_update <commit> <how to restart it by hand>`. Fails when the board
# still runs another commit.
finish_update() {
  local commit=$1 running waited=0 version
  until running=$(curl -sf "$KANBAN/api/system/update") || ((waited >= 300)); do
    sleep 5
    ((waited += 5))
  done
  running=$(jq -r '.runningCommit // empty' <<<"$running" 2>/dev/null)
  if [[ -n $running && $running != "$commit" ]]; then
    update_failed "Rebuilt the board on ${commit:0:7}, but it still runs ${running:0:7}. Restart it yourself: $2"
    return 1
  fi
  version=$("${update_git[@]}" log -1 --format='%h %s')
  echo "updated ultrakanban to $version"
  report "$(jq -nc --arg message "Updated to $version${kept:+; kept $kept}" \
    --argjson fields "$(checkout_state "$branch")" '$fields + {state: "done", message: $message}')" \
    >/dev/null || echo "couldn't report the update to $KANBAN"
}
