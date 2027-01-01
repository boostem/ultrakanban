# What the tests of finding skills (skill-find-test.sh, skill-ask-test.sh) run the loop's functions against: a fake board,
# skills.sh, `skills` CLI, SkillSpector and claude, all in a directory of their own ($tmp), and helpers to set them up.
# Sourced by them, with nothing else in between.

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d) || exit 1
# The copies are read-only.
trap 'chmod -R u+w "${tmp:?}"; rm -rf "${tmp:?}"' EXIT
export TMPDIR=$tmp
unset LOOP_ID GIT_DIR GIT_WORK_TREE DOCKER_ARGS CLAUDE_ARGS AGENT_API_KEY AGENT_API_KEY_FILE SKILL_FIND_TIMEOUT \
  SKILL_SEARCH_URL SKILL_FETCH_TIMEOUT SKILL_SCAN_TIMEOUT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=$tmp/gitconfig GH_TOKEN=token HOME=$tmp/home
printf '[init]\n\tdefaultBranch = main\n[user]\n\tname = Someone\n\temail = someone@example.com\n' >"$GIT_CONFIG_GLOBAL"
mkdir -p "$tmp/bin" "$tmp/home" "$tmp/state/github" "$tmp/scans-as" "$tmp/reads-as" "$tmp/asked" "$tmp/links" "$tmp/runs" "$tmp/tickets"
export PATH=$tmp/bin:$PATH

# --- The fakes, which note what happens in $tmp/events, in order ---

# stub <name>: a command of that name, from the script on its input.
stub() {
  { printf '#!/usr/bin/env bash\ntmp=%q\n' "$tmp" && cat; } >"$tmp/bin/$1"
  chmod +x "$tmp/bin/$1"
}

# The board, with a library, links, searches and runs that stay, and skills.sh, which answers with $tmp/results.
stub curl <<'STUB'
args=$* method=GET url='' data='' format='' out=''
while (($#)); do
  case $1 in
    -X) method=$2 && shift ;;
    -w) format=$2 && shift ;;
    -d) data=$2 && shift ;;
    --data-binary) data=$(cat) && shift ;;
    -o) out=$2 && shift ;;
    -H | -A | --max-time | --max-filesize) shift ;;
    http*) url=$1 ;;
  esac
  shift
done
if [[ $url != http://kanban/* ]]; then
  echo "search $url" >>"$tmp/events"
  printf '%s\n' "$args" >>"$tmp/search-args"
  [[ -e $tmp/results ]] && cat "$tmp/results" || exit 7
  exit
fi
path=${url#*/api} code=200 body='{}'
change() { jq -c "${@:2}" "$tmp/$1" >"$tmp/$1.new" && mv "$tmp/$1.new" "$tmp/$1"; }
ticket=${path#/tickets/} && ticket=${ticket%%/*}
case "$method $path" in
  "GET /skills") [[ ! -e $tmp/no-library ]] && body=$(cat "$tmp/library") || exit 22 ;;
  "GET /skills/settings") body=$(cat "$tmp/skill-settings") || exit 22 ;;
  "GET /skills?status=active") body=$(jq -c 'map(select(.status == "active"))' "$tmp/library") ;;
  "GET /skills/"*) body=$(jq -ce --arg id "${path##*/}" '.[] | select(.id == $id)' "$tmp/library") || exit 22 ;;
  "GET /skill-searches") body=$(jq -c reverse "$tmp/searches") ;;
  "GET /skill-searches?ticket="*"&status=open")
    ticket=${path#*ticket=} && ticket=${ticket%%&*}
    body=$(jq -c --arg id "$ticket" 'map(select(.ticketId == $id and .status == "open")) | reverse' "$tmp/searches") ;;
  "GET /boards/"*) body=$(cat "$tmp/board") ;;
  "GET /tickets/"*"/skills?usable=true")
    body=$(jq -c --rawfile links <(cat "$tmp/links/$ticket" 2>/dev/null) \
      '($links | split("\n")) as $ids | map(select(.status == "active" and (.id | IN($ids[]))))' "$tmp/library") ;;
  "GET /tickets/"*"/runs") body=$(cat "$tmp/runs/$ticket" 2>/dev/null || echo '[]') ;;
  "GET /tickets/"*"/activity") body='[]' ;;
  "GET /tickets/"*) [[ -e $tmp/tickets/$ticket ]] && body=$(cat "$tmp/tickets/$ticket") || exit 22 ;;
  GET*) exit 22 ;;
  "POST /skills")
    code=201 name=$(jq -r .skillId <<<"$data") found_for=$(jq -r .ticketId <<<"$data")
    status=$(jq -r 'if .scan.verdict == "SAFE" and .scan.complete then "active"
      elif .scan.verdict == "DO_NOT_INSTALL" then "blocked" else "held" end' <<<"$data")
    body=$(jq -c --arg status "$status" '. + {id: "id-\(.skillId)", status: $status, allowedBy: null, remoteHead: .ref,
      checkedAt: (now | todate)}' <<<"$data")
    change library --argjson skill "$body" '. + [$skill]'
    [[ $status != active ]] || echo "id-$name" >>"$tmp/links/$found_for"
    echo "record $name $status" >>"$tmp/events" ;;
  "PATCH /skills/"*)
    if jq -e .checked <<<"$data" >/dev/null; then
      change library --arg id "${path##*/}" --argjson data "$data" \
        'map(if .id == $id then . + {checkedAt: (now | todate), checked: $data.checked} else . end)'
    else
    status=$(jq -r 'if .scan.verdict == "SAFE" and .scan.complete then "active"
      elif .scan.verdict == "DO_NOT_INSTALL" then "blocked" else "held" end' <<<"$data")
    change library --arg id "${path##*/}" --arg status "$status" --argjson scan "$data" \
      'map(if .id == $id then . + $scan + {status: $status} else . end)'
    body=$(jq -c --arg id "${path##*/}" '.[] | select(.id == $id)' "$tmp/library")
    [[ -z $out ]] || printf '%s' "$body" >"$out"
    echo "report ${path##*/} $status" >>"$tmp/events"
    fi ;;
  "POST /tickets/"*"/skills")
    id=$(jq -r .skill <<<"$data")
    if jq -e --arg id "$id" 'any(.[]; .id == $id and .status == "active")' "$tmp/library" >/dev/null; then
      code=201
      echo "$id" >>"$tmp/links/$ticket"
      echo "link $ticket $id" >>"$tmp/events"
    else
      code=409
    fi ;;
  "POST /tickets/"*"/skill-searches")
    code=201
    change searches --arg ticket "$ticket" --argjson search "$data" '. + [{id: "q\(length + 1)", ticketId: $ticket, reason: "",
      origin: "agent", status: "open", picked: null, outcome: ""} + $search]' ;;
  "PATCH /skill-searches/"*)
    change searches --arg id "${path##*/}" --argjson end "$data" 'map(if .id == $id then . + $end else . end)'
    echo "close ${path##*/}" >>"$tmp/events" ;;
  "POST /skill-searches") code=201 && change searches --argjson search "$data" '. + [$search + {status: "done"}]' ;;
  "POST /tickets/"*"/runs") code=201 && printf '[%s]\n' "$data" >"$tmp/runs/$ticket" ;;
  "POST /tickets/"*"/usage") code=201 && printf '%s\n' "$data" >>"$tmp/usage" ;;
  "POST /tickets/"*"/comments") code=201 && jq -r .body <<<"$data" >>"$tmp/notes" ;;
esac
[[ $method == GET || $format == *'\n'* ]] && printf '%s' "$body"
printf "${format//%\{http_code\}/$code}"
STUB

# git, whose ls-remote says $tmp/head is the newest commit, or fails without $tmp/checks.
real_git=$(command -v git)
stub git <<STUB
if [[ \$1 != ls-remote ]]; then exec "$real_git" "\$@"; fi
[[ -e \$tmp/checks ]] || exit 1
echo "check \${2#https://github.com/}" >>"\$tmp/events"
printf '%s\tHEAD\n' "\$(cat "\$tmp/head")"
STUB

# The skills CLI: installs a skill of the name asked for, or hangs, or fails.
stub npx <<'STUB'
echo "fetch $6" >>"$tmp/events"
[[ ! -e $tmp/npx-hangs ]] || sleep 30
[[ ! -e $tmp/npx-fails ]] || exit 1
mkdir -p ".claude/skills/$6"
printf -- '---\nname: %s\ndescription: What %s is for.\n---\n\n# %s\n' "$6" "$6" "$6" >".claude/skills/$6/SKILL.md"
printf '{"skills":{"%s":{"commit":"0123456789abcdef0123456789abcdef01234567"}}}' "$6" >skills-lock.json
STUB

# SkillSpector: what it says of a skill is in $tmp/scans-as/<name> (SAFE without one), or the status it fails with. In a deep
# scan that is in $tmp/reads-as/<name>, or "failed" when Claude doesn't answer, and "hangs".
stub skillspector <<'STUB'
if [[ $1 == --version ]]; then echo "skillspector $(cat "$tmp/scanner")"; exit; fi
name=$(basename "${!#}")
deep=true as=reads-as did=read
if [[ " $* " == *" --no-llm "* ]]; then deep=false as=scans-as did=scan; fi
echo "$did $name" >>"$tmp/events"
says=$(cat "$tmp/$as/$name" 2>/dev/null || echo SAFE)
[[ $says != [0-9]* ]] || exit "$says"
[[ $says != hangs ]] || sleep 30
while [[ $1 != --output ]]; do shift; done
jq -n --arg verdict "$says" --argjson deep "$deep" '($verdict != "failed") as $ok | {execution_successful: $ok,
  analysis_completeness: {is_complete: $ok}, metadata: ({llm_requested: $deep, skillspector_version: "2.14.0"} +
    if $deep then {llm_available: true, llm_calls_attempted: 3, llm_calls_succeeded: (if $ok then 3 else 0 end)} else {} end),
  risk_assessment: {score: 10, severity: "LOW", recommendation: (if $ok then $verdict else "CAUTION" end)}, issues: []}' >"$2"
[[ $says != failed ]] || exit 2
STUB

# claude: a call with a schema gets the canned answer for it ($tmp/pick, $tmp/shortlist, $tmp/library-pick), and anything
# else is the run. Only for this test: a loop elsewhere that finds it on its PATH gets an error.
stub claude <<'STUB'
if [[ $PWD/ != "$tmp"/* ]]; then echo "the test's claude: not in $PWD" >&2; exit 1; fi
if [[ $1 == --help ]]; then exit; fi
kind=run
case "$*" in *'"queries"'*) kind=pick ;; *'"order"'*) kind=shortlist ;; *'"use"'*) kind=library ;; esac
echo "claude $kind" >>"$tmp/events"
cat >"$tmp/asked/$kind.in"
printf '%s\n' "$@" >"$tmp/asked/$kind.args"
pwd >"$tmp/asked/$kind.cwd"
if [[ $kind == run ]]; then
  # What the test has this run do, if anything: $tmp/does/<n>, for the nth one.
  mkdir -p "$tmp/does"
  n=$(($(cat "$tmp/does/count" 2>/dev/null || echo 0) + 1))
  echo "$n" >"$tmp/does/count"
  cp "$tmp/asked/run.in" "$tmp/asked/run$n.in" && cp "$tmp/asked/run.args" "$tmp/asked/run$n.args"
  if [[ -e $tmp/does/$n ]]; then source "$tmp/does/$n"; fi
  echo '{"type": "result", "subtype": "success", "is_error": false, "result": "done"}'
  exit
fi
jq -nc --argjson answer "$(cat "$tmp/${kind/library/library-pick}" 2>/dev/null || echo null)" '{type: "result", total_cost_usd: 0.5,
  duration_ms: 100, modelUsage: {"claude-haiku": {inputTokens: 1, outputTokens: 2, cacheReadInputTokens: 3,
  cacheCreationInputTokens: 4, costUSD: 0.5}}} + if $answer then {is_error: false, structured_output: $answer}
  else {is_error: true, result: "Something broke"} end'
STUB

# --- The loop ---

git init --quiet "$tmp/checkout" && git -C "$tmp/checkout" commit --quiet --allow-empty -m first || exit 1
cd "$tmp/checkout" || exit 1

KANBAN=http://kanban BOARD=b AGENT=claude LOOP_ACTOR=claude-loop MODEL=opus EFFORT=high WORKER=claude/opus/high
STATE_DIR=$tmp/state SKILLS_DIR=$tmp/skills DOCKER=docker DOCKER_IMAGE=image RUN_SCOPE=0 INHIBIT_SLEEP=0
TICKET_TIMEOUT=60 TICKET_CHECK_SECONDS=30 RUN_STEP_SECONDS=0 PLANS=1 CONFLICTS_ONLY=0 PLAN_EFFORT=high AGENT_LOOP_CLEAN=0
TODO_COLUMN=Todo BACKLOG_COLUMN=Backlog IN_PROGRESS_COLUMN='In progress' CANCELLED_COLUMN=Cancelled MAX_ATTEMPTS=3
RETRY_SECONDS=600 MAX_BUILD_GB=30 MARKER='<!-- marker -->' model=opus effort=high worker=$WORKER api_key_budget='' stopping='' claude_args=()
export SKILLS_DIR
for part in triage board ci checkout run tickets plans skills; do
  # shellcheck source=/dev/null
  source "$here/$part.sh"
done
eval "$(grep -E '^(USAGE_LIMIT|API_CREDIT)_PATTERN=' "$here/../agent-loop.sh")"
check_scopes >/dev/null

fail=0
check() {
  if [[ $2 == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: want '$3', got '$2'"; fail=1; fi
}

board_is() {
  jq -nc "{board: ({agentEnabled: true, agentAllSkills: false, agentFindSkills: true, agentDocker: false} + $1),
    tags: [{id: \"t1\", name: \"3d\"}, {id: \"t2\", name: \"other\"}], epics: [{id: \"e1\", title: \"The game\"}],
    columns: [{id: \"doing\", name: \"In progress\"}, {id: \"review\", name: \"In review\"}], tickets: []}" >"$tmp/board"
  refresh_board
}
# ticket <id> <title>: a ticket of the agent's, in progress, that nothing was done on yet.
ticket() {
  jq -nc --arg id "$1" --arg title "$2" '{id: $id, title: $title, description: "THE DESCRIPTION", tagIds: ["t1"],
    epicId: "e1", assignee: "claude/opus/high", columnId: "doing", approval: null}' >"$tmp/tickets/$1"
  rm -f "${tmp:?}/links/$1" "${tmp:?}/runs/$1"
}
# deep_scans <true|false>: the library's setting.
deep_scans() { echo "{\"deepScan\": $1}" >"$tmp/skill-settings"; }
# a_day_later: every skill was last checked for a newer version more than 24 hours ago.
a_day_later() {
  jq -c 'map(. + {checkedAt: (now - 90000 | todate)})' "$tmp/library" >"$tmp/l" && mv "$tmp/l" "$tmp/library"
}
castle() { ticket x "Model the castle in Blender"; }
# found <source/skillId:installs...>: what skills.sh finds from now on.
found() {
  printf '%s\n' "$@" | jq -Rc 'capture("^(?<id>(?<source>.*)/(?<skillId>[^/]*)):(?<installs>[0-9]+)$") |
    .installs |= tonumber | .name = .skillId' | jq -cs '{skills: .}' >"$tmp/results"
}
ids() { if (($#)); then printf '%s\n' "$@" | jq -Rc . | jq -cs .; else echo '[]'; fi; }
# What the model answers from now on: picks <use, separated by spaces> <query...>, and shortlists <id...>.
picks() {
  # shellcheck disable=SC2086
  jq -nc --argjson use "$(ids $1)" --argjson queries "$(ids "${@:2}")" '{use: $use, queries: $queries}' >"$tmp/pick"
}
shortlists() { jq -nc --argjson order "$(ids "$@")" '{order: $order, reason: "It fits."}' >"$tmp/shortlist"; }
# A new library, and nothing searched, found or noted.
fresh() {
  echo '[]' | tee "$tmp/library" >"$tmp/searches"
  chmod -R u+w "$tmp/skills" 2>/dev/null
  rm -rf "${tmp:?}/skills" "${tmp:?}/results" "${tmp:?}/no-library" "${tmp:?}/npx-hangs" "${tmp:?}/npx-fails" \
    "${tmp:?}/does" "${tmp:?}/library-pick" "${tmp:?}/checks"
  rm -f "${tmp:?}/scans-as/"* "${tmp:?}/reads-as/"* "${tmp:?}/links/"*
  deep_scans false
  board_is '{}'
  castle
  picks "" "blender modeling"
}
# first_run [ticket] [state]: the ticket's run right after its claim.
first_run() {
  local state=${2:-}
  : >"$tmp/events" && : >"$tmp/usage" && : >"$tmp/notes" && : >"$tmp/search-args"
  rm -f "${tmp:?}/asked/"*
  write_state "${1:-x}" "${state:-"{\"claim\": true}"}"
  run_on_ticket "${1:-x}" "Work it." '{}' claim >"$tmp/log" 2>&1
}
events() { grep -vE '^(claude run|search )' "$tmp/events" | paste -sd ,; }
count() { grep -c "^$1" "$tmp/events"; }
ran() { [[ $(tail -n 1 "$tmp/events") == "claude run" ]] && echo ran || echo "didn't run"; }
offered() { grep -oE "$tmp/skills/[^ ]*" "$tmp/asked/run.args" | sed "s|$tmp/skills/||; s|/SKILL.md||" | paste -sd ' '; }
# Of the last search recorded, and how many there are.
search() { jq -r ".[-1] | $1" "$tmp/searches"; }
searches() { jq length "$tmp/searches"; }
option() { grep -A1 -x -e "$2" "$tmp/asked/$1.args" | tail -n 1; }
quarantines() { find "$STATE_DIR/tmp" -name 'skill*' 2>/dev/null | wc -l; }

echo 2.14.0 >"$tmp/scanner"
