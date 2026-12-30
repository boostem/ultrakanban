#!/usr/bin/env bash
# A hook of claude's, run after each tool call of a run that is watched for hardware limits (see use_limit_hook in
# run.sh and check_limits in guardrails.sh): gives the agent the limit hit the run's watcher left in the given directory,
# if there is a new one, as context next to the tool's result. It says nothing otherwise.
#
# A killed command ends before the watcher's next look, so when the run's cgroup counts more than the watcher has seen,
# this waits for it.
input=$(cat)
dir=${1:-}
[[ -d $dir ]] || exit 0

count() {
  local name value
  {
    while read -r name value; do [[ $name != "$2" ]] || { echo "$value"; return; }; done
  } 2>/dev/null <"$1"
  echo 0
}

for ((i = 0; i < 75; i++)); do
  [[ ! -e $dir/hit ]] || break
  read -r cgroup kills _ tasks _ 2>/dev/null <"$dir/seen" || break
  (($(count "$cgroup/memory.events" oom_kill) > kills || $(count "$cgroup/pids.events" max) > tasks)) || break
  sleep 0.2
done
# Taken with a rename, so that only one of several tool calls that end together tells it.
mv "$dir/hit" "$dir/hit.$$" 2>/dev/null || exit 0
jq -c --rawfile hit "$dir/hit.$$" \
  '{hookSpecificOutput: {hookEventName: (.hook_event_name // "PostToolUse"), additionalContext: $hit}}' <<<"$input"
rm -f "$dir/hit.$$"
