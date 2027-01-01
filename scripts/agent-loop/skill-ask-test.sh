#!/usr/bin/env bash
# Checks a run that asks for a skill while it works on a ticket (skills.sh, run_on_ticket), with a fake board, skills.sh,
# `skills` CLI, SkillSpector and claude: bash scripts/agent-loop/skill-ask-test.sh
set -uo pipefail
# shellcheck source=skill-fakes.sh
source "$(dirname "${BASH_SOURCE[0]}")/skill-fakes.sh"

# does <n> <command>: what the nth run since fresh does. With `asks <query>` it asks for a skill, as an agent would.
does() { mkdir -p "$tmp/does" && printf '%s\n' "$2" >>"$tmp/does/$1"; }
asks() {
  printf 'curl -s -X POST -H "X-Actor: claude/opus/high" -d %q http://kanban/api/tickets/x/skill-searches' \
    "{\"query\": \"$1\", \"reason\": \"The textures need it\"}"
}
# The ticket changes: becomes <jq filter>.
becomes() { printf 'jq -c %q "$tmp/tickets/x" >"$tmp/t" && mv "$tmp/t" "$tmp/tickets/x"' "$1"; }
# A run for feedback on ticket x, whose first run was long ago, so the loop doesn't look for skills before it.
feedback_run() {
  first_run x "${1:-"{\"activity\": 3}"}"
}
# The ticket's next run, whatever its state is now.
next_run() {
  : >"$tmp/events" && : >"$tmp/notes"
  run_on_ticket x "Go on." '{"activity": 5}' later "" "" 1 "${1:-0}" >"$tmp/log" 2>&1
}
runs() { grep -c "^claude run" "$tmp/events"; }
prompt() { cat "$tmp/asked/run$1.in"; }
says() { grep -cF -e "$2" "$tmp/asked/run$1.in"; }
arg() { grep -A1 -x -e "$2" "$tmp/asked/run$1.args" | tail -n 1; }
told() { grep -cF -e "$2" "$tmp/asked/run$1.args"; }
state() { read_state x | jq -c "$1"; }
found_line="- blender is in the library now, at $tmp/skills/id-blender/SKILL.md: read it and carry on"
nothing_line='- nothing that scans safe was found for "blender": carry on without a skill'

# --- Found ---

fresh
found a/one/blender:5000
shortlists a/one/blender
does 1 "$(asks blender)"
feedback_run
check "after the run that asked: search, download, scan, record and close, then another run" \
  "$(paste -sd , "$tmp/events" | sed 's/search [^,]*/search/')" \
  "claude run,search,claude shortlist,fetch blender,scan blender,record blender active,close q1,claude run"
check "in the same session" "$(arg 2 --resume)" "$(arg 1 --session-id)"
check "told that it is there, and where" "$(says 2 "$found_line")" 1
check "and not its task again, nor that it was cut off" "$(says 2 "Work it.") $(says 2 "stopped before it finished")" "0 0"
check "with the skill in the system prompt, which the first lacked" \
  "$(told 1 "$tmp/skills/id-blender/SKILL.md") $(told 2 "$tmp/skills/id-blender/SKILL.md")" "0 1"
check "the search is closed" "$(search '"\(.status) \(.picked) \(.results) \(.outcome)"')" \
  "done id-blender 1 downloaded, and its scan says SAFE"
check "the skill is the ticket's because a run asked" "$(jq -r '.[0].origin' "$tmp/library")" agent
check "the ticket is told" "$(grep -c '^- `blender` from `a/one`: downloaded' "$tmp/notes")" 1
check "both runs are kept, and the session for the next one" \
  "$(state '[(.runs | length), .skillRuns, .session.done, .skillAnswers]')" '[2,1,true,null]'
next_run
check "the next run starts as ever" "$(events) $(runs) $(says 3 "$found_line")" " 1 0"
check "and the count stays" "$(state .skillRuns)" 1

# --- Nothing found ---

fresh
found a/one/blender:5000
shortlists a/one/blender
echo CAUTION >"$tmp/scans-as/blender"
does 1 "$(asks blender)"
feedback_run
check "nothing that scans SAFE: the next run is told so" "$(runs) $(says 2 "$nothing_line") $(says 2 "$found_line")" "2 1 0"
check "and has no skill" "$(told 2 "$tmp/skills/")" 0
check "the search says why" "$(search '"\(.status) \(.picked) \(.outcome)"')" \
  "done null 1 candidate, none scanned SAFE (a/one/blender: CAUTION)"

fresh
found a/one/blender:5000
shortlists a/one/blender
does 1 "$(asks blender)"
does 1 "$(asks Zdog)"
feedback_run
check "two searches of one run: one more run, with a line for each" \
  "$(runs) $(says 2 "$found_line") $(grep -c '^- ' "$tmp/asked/run2.in") $(jq -r '[.[].status] | join(" ")' "$tmp/searches")" \
  "2 2 2 done done"

# --- The library first ---

fresh
found a/one/blender:5000
shortlists a/one/blender
feedback_run
ticket y "Another one"
skill_finder y find_skills y blender >/dev/null 2>&1
echo '{"use": ["nope", "id-blender"]}' >"$tmp/library-pick"
does 2 "$(asks "blender textures")"
feedback_run
check "a skill another ticket brought in: linked, without a search or a download" \
  "$(events) $(count search)" "claude library,link x id-blender,close q2 0"
check "and the next run told" "$(says 3 "$found_line") $(told 3 "$tmp/skills/id-blender/SKILL.md")" "1 1"
check "the call gets the query, the reason and the library, as data" \
  "$(jq -c '[.query, .reason, .library[0].id]' "$tmp/asked/library.in")" \
  '["blender textures","The textures need it","id-blender"]'
check "and no tools" "[$(option library --tools)]" "[]"

touch "$tmp/checks"
a_day_later
jq -r '.[0].ref' "$tmp/library" >"$tmp/head"
does 4 "$(asks "blender textures")"
feedback_run
check "and it is checked for a newer version" "$(events)" "claude library,link x id-blender,close q3,check a/one"

# --- The run had finished with the ticket ---

over="done null not looked for: the run had finished with the ticket"
for change in 'columnId = "review"' 'assignee = null' 'assignee = "someone"'; do
  fresh
  found a/one/blender:5000
  does 1 "$(asks blender)"
  does 1 "$(becomes ".$change")"
  feedback_run
  check "asked, and then $change: no search and no more runs" "$(runs) $(events)" "1 close q1"
  check "its search is closed with the reason" "$(search '"\(.status) \(.picked) \(.outcome)"')" "$over"
done

fresh
does 1 "$(asks blender)"
does 1 "$(becomes '.approval = "pending"')"
feedback_run
check "a plan that waits for approval: no run until then" "$(runs) $(search .status) $(state .session.done)" "1 open true"
found a/one/blender:5000
shortlists a/one/blender
eval "$(becomes '.approval = "approved"')"
next_run
check "and the run after it has the answer" "$(says 2 "$found_line") $(says 2 "Go on.")" "1 1"

# --- Left over ---

left_open() {
  jq -nc '[{id: "q1", ticketId: "x", query: "blender", reason: "", origin: "agent", status: "open", picked: null,
    outcome: ""}]' >"$tmp/searches"
}
for fix in 0 1; do
  fresh
  found a/one/blender:5000
  shortlists a/one/blender
  left_open
  write_state x '{"activity": 3, "session": {"id": "s", "checkout": "", "worker": ""}}'
  next_run "$fix"
  check "an open search is made before the next run (fix $fix)" "$(events) $(runs)" \
    "claude shortlist,fetch blender,scan blender,record blender active,close q1 1"
  check "which is told, along with what it is for" "$(says 1 "$found_line") $(says 1 "Go on.")" "1 1"
  check "and doesn't count as one more run" "$(state .skillRuns)" null
done

fresh
found a/one/blender:5000
echo "" >"$tmp/scanner"
left_open
write_state x '{"activity": 3}'
next_run
check "without the scanner it is closed with that reason" "$(events) $(search .outcome)" \
  "close q1 failed: SkillSpector $SKILLSPECTOR_VERSION or newer isn't installed"
check "and the run is told" "$(runs) $(says 1 "$nothing_line")" "1 1"
echo 2.14.0 >"$tmp/scanner"

fresh
found a/one/blender:5000
shortlists a/one/blender
does 1 "$(asks blender)"
does 1 'echo $(($(date +%s) + 600)) >"$tmp/pause"'
ln -sf "$tmp/pause" "$PAUSE_FILE"
feedback_run
rm -f "$PAUSE_FILE" "$tmp/pause"
check "out of usage by the time the run ends: nothing yet" "$(runs) $(events) $(search .status)" "1  open"
check "the run counts as one that didn't end" "$(state '[.activity, .session.done, (.session.why | length > 0)]')" \
  '[3,null,true]'
next_run
check "and the next one carries on with the answer" "$(says 2 "$found_line") $(arg 2 --resume)" "1 $(arg 1 --session-id)"

fresh
write_state x '{"activity": 3, "skillAnswers": "\n- THE ANSWER", "session": {"id": "s", "checkout": "", "worker": ""}}'
next_run
check "answers no run got to read, as the loop stopped, come with the next" "$(says 1 "THE ANSWER") $(state .skillAnswers)" \
  "1 null"

# --- No more than two ---

fresh
for n in 1 2 3; do does "$n" "$(asks "tool $n")"; done
found a/one/x:5000
shortlists
feedback_run
check "no more than two more runs" "$(runs) $(state .skillRuns)" "3 2"
check "the search left is closed, and the ticket says so" "$(search '"\(.status) \(.outcome)"') $(grep -c 'asked for a skill again' "$tmp/notes")" \
  "done not looked for: the ticket already had 2 runs after asking 1"
does 4 "$(asks "tool 4")"
next_run
check "nor after a later run" "$(runs) $(search .status)" "1 done"

# --- The session and the work ---

fresh
found a/one/blender:5000
shortlists a/one/blender
does 1 "$(asks blender)"
does 2 'echo "No conversation found with session ID: x" >&2; exit 1'
feedback_run
check "the session is gone: a new one gets the whole task and the answer" \
  "$(runs) $([[ -n $(arg 3 --session-id) ]] && echo new) $(says 3 "Work it.") $(says 3 "$found_line")" "3 new 1 1"

git clone --quiet --bare "$tmp/checkout" "$tmp/origin.git" 2>/dev/null
git remote add origin "$tmp/origin.git" && git fetch --quiet origin && git remote set-head origin --auto >/dev/null
fresh
does 1 "$(asks blender)"
does 1 'git switch --quiet -c work && echo half >file'
does 2 'echo "$(git branch --show-current) $(cat file)" >"$tmp/seen"'
AGENT_LOOP_CLEAN=1
feedback_run
check "the work the run left is still there" "$(runs) $(cat "$tmp/seen")" "2 work half"
AGENT_LOOP_CLEAN=0
git checkout --quiet main

# --- How a run knows ---

fresh
feedback_run
check "a run that asks for nothing: nothing changes" "$(events) $(runs) $(state .skillRuns)" " 1 null"
check "it is told how to ask, for its ticket" \
  "$(told 1 "# Asking for a skill") $(told 1 "POST http://kanban/api/tickets/x/skill-searches")" "1 1"
board_is '{agentAllSkills: true}'
next_run
check "with all skills on too" "$(told 2 "# Asking for a skill")" 1
board_is '{agentFindSkills: false}'
next_run
check "not with the setting off" "$(told 3 "# Asking for a skill")" 0
board_is '{}'
use_skills
check "nor is a planning run" "$(grep -c "Asking for a skill" <<<"${skill_args[*]-}")" 0
check "claude refuses to run anywhere but here" "$(cd / && claude -p 2>&1 </dev/null; echo $?)" \
  "the test's claude: not in /"$'\n'1
exit $fail
