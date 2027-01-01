#!/usr/bin/env bash
# Checks finding skills for a ticket before its first run (skills.sh), with a fake board, skills.sh, `skills` CLI,
# SkillSpector and claude: bash scripts/agent-loop/skill-find-test.sh
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
tmp=$(mktemp -d) || exit 1
# The copies are read-only.
trap 'chmod -R u+w "${tmp:?}"; rm -rf "${tmp:?}"' EXIT
export TMPDIR=$tmp
unset LOOP_ID GIT_DIR GIT_WORK_TREE DOCKER_ARGS CLAUDE_ARGS AGENT_API_KEY AGENT_API_KEY_FILE SKILL_FIND_TIMEOUT \
  SKILL_SEARCH_URL SKILL_FETCH_TIMEOUT SKILL_SCAN_TIMEOUT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=$tmp/gitconfig GH_TOKEN=token HOME=$tmp/home
printf '[init]\n\tdefaultBranch = main\n[user]\n\tname = Someone\n\temail = someone@example.com\n' >"$GIT_CONFIG_GLOBAL"
mkdir -p "$tmp/bin" "$tmp/home" "$tmp/state/github" "$tmp/scans-as" "$tmp/asked" "$tmp/links" "$tmp/runs" "$tmp/tickets"
export PATH=$tmp/bin:$PATH

# --- The fakes, which note what happens in $tmp/events, in order ---

# stub <name>: a command of that name, from the script on its input.
stub() {
  { printf '#!/usr/bin/env bash\ntmp=%q\n' "$tmp" && cat; } >"$tmp/bin/$1"
  chmod +x "$tmp/bin/$1"
}

# The board, with a library, links, searches and runs that stay, and skills.sh, which answers with $tmp/results.
stub curl <<'STUB'
args=$* method=GET url='' data='' format=''
while (($#)); do
  case $1 in
    -X) method=$2 && shift ;;
    -w) format=$2 && shift ;;
    -d) data=$2 && shift ;;
    --data-binary) data=$(cat) && shift ;;
    -H | -o | -A | --max-time | --max-filesize) shift ;;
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
  "GET /skills?status=active") body=$(jq -c 'map(select(.status == "active"))' "$tmp/library") ;;
  "GET /skill-searches") body=$(jq -c reverse "$tmp/searches") ;;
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
    body=$(jq -c --arg status "$status" '. + {id: "id-\(.skillId)", status: $status, allowedBy: null}' <<<"$data")
    change library --argjson skill "$body" '. + [$skill]'
    [[ $status != active ]] || echo "id-$name" >>"$tmp/links/$found_for"
    echo "record $name $status" >>"$tmp/events" ;;
  "POST /tickets/"*"/skills")
    id=$(jq -r .skill <<<"$data")
    if jq -e --arg id "$id" 'any(.[]; .id == $id and .status == "active")' "$tmp/library" >/dev/null; then
      code=201
      echo "$id" >>"$tmp/links/$ticket"
      echo "link $ticket $id" >>"$tmp/events"
    else
      code=409
    fi ;;
  "POST /skill-searches") code=201 && change searches --argjson search "$data" '. + [$search + {status: "done"}]' ;;
  "POST /tickets/"*"/runs") code=201 && printf '[%s]\n' "$data" >"$tmp/runs/$ticket" ;;
  "POST /tickets/"*"/usage") code=201 && printf '%s\n' "$data" >>"$tmp/usage" ;;
  "POST /tickets/"*"/comments") code=201 && jq -r .body <<<"$data" >>"$tmp/notes" ;;
esac
[[ $method == GET || $format == *'\n'* ]] && printf '%s' "$body"
printf "${format//%\{http_code\}/$code}"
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

# SkillSpector: what it says of a skill is in $tmp/scans-as/<name> (SAFE without one), or the status it fails with.
stub skillspector <<'STUB'
if [[ $1 == --version ]]; then echo "skillspector $(cat "$tmp/scanner")"; exit; fi
name=$(basename "${!#}")
echo "scan $name" >>"$tmp/events"
says=$(cat "$tmp/scans-as/$name" 2>/dev/null || echo SAFE)
[[ $says != [0-9]* ]] || exit "$says"
while [[ $1 != --output ]]; do shift; done
jq -n --arg verdict "$says" '{execution_successful: true, analysis_completeness: {is_complete: true},
  metadata: {llm_requested: false, skillspector_version: "2.14.0"},
  risk_assessment: {score: 10, severity: "LOW", recommendation: $verdict}, issues: []}' >"$2"
STUB

# claude: a call with a schema gets the canned answer for it ($tmp/pick, $tmp/shortlist), and anything else is the run.
# Only for this test: a loop elsewhere that finds it on its PATH gets an error.
stub claude <<'STUB'
if [[ $PWD/ != "$tmp"/* ]]; then echo "the test's claude: not in $PWD" >&2; exit 1; fi
if [[ $1 == --help ]]; then exit; fi
kind=run
case "$*" in *'"queries"'*) kind=pick ;; *'"order"'*) kind=shortlist ;; esac
echo "claude $kind" >>"$tmp/events"
cat >"$tmp/asked/$kind.in"
printf '%s\n' "$@" >"$tmp/asked/$kind.args"
pwd >"$tmp/asked/$kind.cwd"
if [[ $kind == run ]]; then
  echo '{"type": "result", "subtype": "success", "is_error": false, "result": "done"}'
  exit
fi
jq -nc --argjson answer "$(cat "$tmp/$kind" 2>/dev/null || echo null)" '{type: "result", total_cost_usd: 0.5,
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
RETRY_SECONDS=600 model=opus effort=high worker=$WORKER api_key_budget='' stopping='' claude_args=()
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
    columns: [], tickets: []}" >"$tmp/board"
  refresh_board
}
# ticket <id> <title>: a ticket nothing was done on yet.
ticket() {
  jq -nc --arg id "$1" --arg title "$2" '{id: $id, title: $title, description: "THE DESCRIPTION", tagIds: ["t1"],
    epicId: "e1"}' >"$tmp/tickets/$1"
  rm -f "${tmp:?}/links/$1" "${tmp:?}/runs/$1"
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
  rm -rf "${tmp:?}/skills" "${tmp:?}/results" "${tmp:?}/no-library" "${tmp:?}/npx-hangs" "${tmp:?}/npx-fails"
  rm -f "${tmp:?}/scans-as/"* "${tmp:?}/links/"*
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

# --- Found, scanned and used ---

fresh
found a/one/blender:5000 b/two/blender-kit:3000 c/three/blender-3d:2000
shortlists a/one/blender b/two/blender-kit c/three/blender-3d
first_run
check "asks, searches, shortlists, and stops at the first that scans SAFE" "$(events)" \
  "claude pick,claude shortlist,fetch blender,scan blender,record blender active"
check "the skill is in the same run's prompt" "$(ran) $(offered)" "ran id-blender"
check "the copy is what was recorded" "$(skill_hash "$tmp/skills/id-blender")" "$(jq -r '.[0].contentHash' "$tmp/library")"
check "with where it is from, for which ticket and query" \
  "$(jq -r '.[0] | "\(.source) \(.skillId) \(.ref) \(.installs) \(.ticketId) \(.query)"' "$tmp/library")" \
  "a/one blender 0123456789abcdef0123456789abcdef01234567 5000 x blender modeling"
check "nothing is left in quarantine" "$(quarantines)" 0
check "the search is recorded" \
  "$(searches) $(search '"\(.ticketId)/\(.query)/\(.results)/\(.picked)/\(.reason)/\(.outcome)"')" \
  "1 x/blender modeling/3/id-blender/It fits./downloaded, and its scan says SAFE"
check "and the ticket told" "$(grep -c '^- `blender` from `a/one`: downloaded .*SAFE' "$tmp/notes")" 1
check "only the query is sent to skills.sh" "$(cat "$tmp/search-args")" \
  "-sf -A curl --max-time 30 --max-filesize 1000000 https://skills.sh/api/search?q=blender%20modeling&limit=10"
check "the calls' tokens count for the ticket, as one run" "$(jq -r 'select(.agent != "claude/opus/high") | "\(.agent) " +
  "\(.inputTokens) \(.outputTokens) \(.cacheReadTokens) \(.cacheWriteTokens) \(.costUsd) \(.durationMs) \(.models | length)"' \
  "$tmp/usage")" "claude/haiku/low 2 4 6 8 1 200 1"

for kind in pick shortlist; do
  check "the $kind call has no tools, skills or MCP servers" \
    "[$(option $kind --tools)] $(grep -c -x -e --disable-slash-commands -e --strict-mcp-config "$tmp/asked/$kind.args")" "[] 2"
  check "a small model, and permissions as they are" \
    "$(option $kind --model) $(option $kind --effort) $(grep -c dangerously "$tmp/asked/$kind.args")" "haiku low 0"
  check "a schema" "$(grep -c -x -e --json-schema "$tmp/asked/$kind.args")" 1
  check "and no CLAUDE.md of the checkout" "$([[ $(cat "$tmp/asked/$kind.cwd") == "$STATE_DIR"/tmp/* ]] && echo yes)" yes
done
check "the first gets the ticket as data" "$(jq -c .ticket "$tmp/asked/pick.in")" \
  '{"title":"Model the castle in Blender","description":"THE DESCRIPTION","tags":["3d"],"epic":"The game"}'
check "the second what skills.sh says" "$(jq -c '[.query, .ticketTitle, .results[0]]' "$tmp/asked/shortlist.in")" \
  '["blender modeling","Model the castle in Blender",{"id":"a/one/blender","name":"blender","source":"a/one","installs":5000}]'

# --- When it runs ---

silent() { check "$1: no call, and the run goes on" "$(events) $(ran)" " ran"; }
first_run
silent "a ticket claimed again after a run"
castle
first_run x '{"claim": true, "session": {"id": "s", "checkout": "", "worker": ""}}'
silent "a resumed run"
castle
first_run x '{"activity": 3}'
silent "a run for feedback"
castle
first_run x '{"claim": true, "runs": [[1, 2]]}'
silent "the retry of a run that failed"
castle
: >"$tmp/events" && write_state x '{"claim": true}'
run_on_ticket x "Fix CI." '{}' ci 1 "" 0 1 >"$tmp/log" 2>&1
silent "a run to fix CI or conflicts"
castle
: >"$tmp/events"
api_key_budget=5
find_first_skills x '{"claim": true}'
api_key_budget=
check "none while usage is out and runs go on the API key" "$(events)" ""
echo $(($(date +%s) + 600)) >"$(model_pause_file haiku)"
first_run
silent "the calls' model is out of usage"
rm "$(model_pause_file haiku)"
castle
board_is '{agentFindSkills: false}'
first_run
silent "the setting is off"
board_is '{}'
for version in 2.0.0 ""; do
  echo "$version" >"$tmp/scanner"
  castle
  first_run
  silent "the scanner's version is '$version'"
  check "which is said the first time" "$(grep -c "isn't installed" "$tmp/log")" "$([[ -n $version ]] && echo 1 || echo 0)"
done
echo 2.14.0 >"$tmp/scanner"

# --- The query call ---

fresh
ticket x "Fix a typo in the README"
picks ""
first_run
check "a typo in the README: one call, no search" "$(events) $(count search) $(searches) $(ran)" "claude pick 0 0 ran"
check "and nothing said on the ticket" "$(offered)$(cat "$tmp/notes")" ""
fresh
found a/one/x:5000
shortlists
picks "" "Zdog 4: 'shaders' & <b>é$(printf 'y%.0s' {1..80})" audio third
first_run
check "at most two queries, in the call's order" "$(count search) $(jq -r '[.[].query[:4]] | join(" ")' "$tmp/searches")" \
  "2 Zdog audi"
check "of 60 plain characters" "$(jq -r '.[0].query | "\(length) \(test("^[A-Za-z0-9 -]+$"))"' "$tmp/searches")" "60 true"
rm "$tmp/pick"
castle
first_run
check "a call that fails: the run goes on" "$(events) $(ran) $(grep -c 'Something broke' "$tmp/log")" "claude pick ran 1"
echo '{"use": "x", "queries": [1, {}, "--"]}' >"$tmp/pick"
castle
first_run
check "so it does with a nonsense answer" "$(events) $(count search) $(ran)" "claude pick 0 ran"

# --- The library first ---

fresh
found a/one/blender:5000
shortlists a/one/blender
first_run
picks "id-blender"
ticket y "Another one, of another board"
first_run y
check "a library skill the call names is linked, without a download or a scan" "$(events) $(offered) $(ran)" \
  "claude pick,link y id-blender id-blender ran"
check "with no search" "$(count search) $(searches)" "0 1"
check "and the ticket told" "$(grep -c '^- `blender` from `a/one`: from the library .*SAFE' "$tmp/notes")" 1
check "the call was given the library and the searches" \
  "$(jq -c '[.library[0], .searches[0]]' "$tmp/asked/pick.in")" \
  '[{"id":"id-blender","name":"blender","description":"What blender is for."},{"query":"blender modeling","outcome":"downloaded, and its scan says SAFE"}]'
ticket z "And one more"
picks "" blender
found a/one/blender:50 b/two/blender:3000
first_run z
check "one a search finds is linked too" "$(events) $(offered)" "claude pick,claude shortlist,link z id-blender id-blender"
check "the shortlist call gets its description" "$(jq -c '[.results[] | .description]' "$tmp/asked/shortlist.in")" \
  '[null,"What blender is for."]'
check "and the search says so" "$(search '"\(.picked) \(.outcome)"')" "id-blender taken from the library"
ticket z "And one more"
picks "nope ../x id-blender"
first_run z
check "ids the library doesn't have are dropped" "$(events)" "claude pick,link z id-blender"

fresh
jq -nc '[range(3) | {id: "id-\(.)", source: "o/r", skillId: "s\(.)", name: "s\(.)", description: "", status: "active",
  scan: {verdict: "SAFE"}}]' >"$tmp/library"
picks "id-2 id-0 id-1" "blender"
found a/one/blender:5000
first_run
check "two skills at most, in the call's order" "$(grep '^link' "$tmp/events" | paste -sd ,) $(count search)" \
  "link x id-2,link x id-0 0"
check "and a query left over is recorded as such" "$(search .outcome)" "not searched: the ticket already got 2 skills"

# --- Search and filter ---

fresh
jq -nc '["held", "blocked", "disabled", "requested"] | map({id: ., source: "Lib/\(.)", skillId: "s", name: "s", description: "",
  status: ., scan: null})' >"$tmp/library"
found open.feishu.cn/s:9000 a.b/c/s:9000 a/b/c/s:9000 x/few/s:99 x/enough/s:100 lib/held/s:9000 lib/blocked/s:9000 \
  lib/disabled/s:9000 lib/requested/s:9000 x/y/-s:9000
shortlists
first_run
check "only GitHub, 100 installs, and nothing the library doesn't use" \
  "$(jq -r '[.results[].id] | join(" ")' "$tmp/asked/shortlist.in")" "x/enough/s"
check "an empty shortlist ends the query" "$(events) $(search '"\(.results) \(.picked) \(.outcome)"') $(ran)" \
  "claude pick,claude shortlist 10 null no result fits ran"
castle
picks "" "Blender  Modeling"
first_run
check "it isn't searched again" "$(count search) $(searches) $(grep -c 'again, as none was found' "$tmp/log")" "0 1 1"
castle
found lib/held/s:9000
picks "" other
first_run
check "without a usable result there is no second call" "$(events) $(search .outcome)" "claude pick no usable result"

# --- One candidate at a time ---

fresh
found a/a/s1:5000 a/a/s2:5000 a/a/s3:5000 a/a/s4:5000
shortlists made/up/s a/a/s1 a/a/s1 a/a/s2 a/a/s3 a/a/s4
echo CAUTION >"$tmp/scans-as/s1"
first_run
check "after a CAUTION, recorded as held, the next one" "$(events)" \
  "claude pick,claude shortlist,fetch s1,scan s1,record s1 held,fetch s2,scan s2,record s2 active"
check "which is used, and not the first" "$(offered) $(ls "$tmp/skills")" "id-s2 id-s2"
fresh
found a/a/s1:5000 a/a/s2:5000 a/a/s3:5000 a/a/s4:5000
echo CAUTION | tee "$tmp/scans-as/s1" >"$tmp/scans-as/s2"
echo DO_NOT_INSTALL >"$tmp/scans-as/s3"
first_run
check "three at most, of the results only" "$(count fetch) $(count scan) $(jq -r '[.[].status] | join(" ")' "$tmp/library")" \
  "3 3 held held blocked"
check "none SAFE: the run starts without a skill" "$(ran) $(offered)$(cat "$tmp/notes")$(ls "$tmp/skills" 2>/dev/null)" "ran "
check "and the search says why" "$(search '"\(.picked) \(.outcome)"')" \
  "null 3 candidates, none scanned SAFE (a/a/s1: CAUTION; a/a/s2: CAUTION; a/a/s3: DO_NOT_INSTALL)"
check "with nothing left in quarantine" "$(quarantines)" 0

# --- Failures ---

fresh
first_run
check "skills.sh doesn't answer" "$(events) $(search .outcome) $(ran)" "claude pick failed: no answer from skills.sh ran"
echo '<html>' >"$tmp/results"
castle
first_run
check "which isn't held against the query, and then answers with something else" \
  "$(count search) $(search .outcome) $(ran)" "1 failed: no answer from skills.sh ran"
fresh
found a/one/blender:5000 b/two/other:5000
shortlists a/one/blender b/two/other
echo 2 >"$tmp/scans-as/blender"
first_run
check "a scan that fails: on to the next" "$(events | cut -d, -f3-) $(offered)" \
  "fetch blender,scan blender,fetch other,scan other,record other active id-other"
fresh
found a/one/blender:5000 b/two/other:5000
echo 2 | tee "$tmp/scans-as/blender" >"$tmp/scans-as/other"
first_run
check "every scan fails" "$(ran) $(offered)$(jq length "$tmp/library") $(search .outcome | cut -d'(' -f1)" \
  "ran 0 failed: 2 candidates, none scanned SAFE "
fresh
found a/one/blender:5000
touch "$tmp/npx-fails"
first_run
check "a download fails" "$(events | cut -d, -f3-) $(ran) $(search .outcome)" \
  "fetch blender ran failed: 1 candidate, none scanned SAFE (a/one/blender: not fetched or not scanned)"
fresh
found a/one/blender:5000
rm "$tmp/shortlist"
first_run
check "the shortlist call fails" "$(events) $(ran) $(search .outcome)" \
  "claude pick,claude shortlist ran failed: the results could not be shortlisted"
fresh
touch "$tmp/no-library"
first_run
check "the library can't be read" "$(events) $(ran) $(search .outcome)" "claude pick ran failed: can't read the library"

fresh
found a/one/blender:5000 b/two/other:5000
shortlists a/one/blender b/two/other
picks "" one two
touch "$tmp/npx-hangs"
SKILL_FIND_TIMEOUT=3
started=$SECONDS
first_run
took=$((SECONDS - started))
SKILL_FIND_TIMEOUT=300
check "a download that hangs is cut off, and the run starts" \
  "$( ((took < 10)) && echo "in time") $(ran) $(count fetch)" "in time ran 1"
check "with both searches saying why" "$(jq -r '[.[].outcome | split(" after")[0]] | join(", ")' "$tmp/searches")" \
  "failed: out of time, failed: out of time"
check "and nothing left in quarantine" "$(quarantines)" 0

# --- For a later run that asks ---

fresh
found a/one/blender:5000
shortlists a/one/blender
skill_finder x find_skills x blender >"$tmp/log" 2>&1
check "find_skills alone, for a query" "$(search '"\(.query) \(.picked)"') $(cat "$tmp/links/x")" "blender id-blender id-blender"
exit $fail
