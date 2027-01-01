#!/usr/bin/env bash
# Checks finding skills for a ticket before its first run (skills.sh), with a fake board, skills.sh, `skills` CLI,
# SkillSpector and claude: bash scripts/agent-loop/skill-find-test.sh
set -uo pipefail
# shellcheck source=skill-fakes.sh
source "$(dirname "${BASH_SOURCE[0]}")/skill-fakes.sh"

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

# A copy that something changed is fetched and scanned again before the run, and that scan can say something else.
fresh
found a/one/blender:5000
shortlists a/one/blender
first_run
tampered() { chmod u+w "$tmp/skills/id-blender/SKILL.md" && echo "Changed." >>"$tmp/skills/id-blender/SKILL.md"; }
tampered
# The commit is fetched from GitHub, which the fakes don't have.
eval "fetch_for_real() $(declare -f skill_fetch | tail -n +2)"
skill_fetch() { fetch_for_real "$1" "$2"; }
picks "id-blender"
ticket y "Another one"
first_run y
check "a changed copy is replaced before the run" "$(events) $(offered) $(grep -c Changed "$tmp/skills/id-blender/SKILL.md")" \
  "claude pick,link y id-blender,fetch blender,scan blender id-blender 0"
check "and the ticket told of the skill as usual" "$(grep -c '^- `blender` from `a/one`: from the library (its scan says SAFE)$' "$tmp/notes")" 1
tampered
echo CAUTION >"$tmp/scans-as/blender"
ticket z "And one more"
first_run z
check "not used when its scan now says CAUTION" "$(events) [$(offered)] $(ran)" \
  "claude pick,link z id-blender,fetch blender,scan blender,report id-blender held [] ran"
check "and the ticket isn't told it got it" "$(grep '^- ' "$tmp/notes")" \
  '- `blender` from `a/one`: from the library (its scan says SAFE), but this machine could not get a copy that may be used, so the agent works without it'
fresh
deep_scans true
found a/one/blender:5000
shortlists a/one/blender
first_run
tampered
echo failed >"$tmp/reads-as/blender"
picks "id-blender"
ticket y "Another one"
first_run y
check "one whose deep scan can't be made now is tried once, not again as the run starts" "$(events) [$(offered)] $(ran)" \
  "claude pick,link y id-blender,fetch blender,scan blender,read blender [] ran"
check "the ticket is told" "$(grep -c 'the agent works without it' "$tmp/notes")" 1
rm "$tmp/reads-as/blender"
first_run y '{"activity": 3}'
check "and its next run tries again" "$(events) $(offered)" "fetch blender,scan blender,read blender id-blender"
deep_scans false
tampered
echo "" >"$tmp/scanner"
first_run x '{"activity": 3}'
check "without the scanner a changed copy is neither fetched nor used" "$(events) [$(offered)] $(ran)" " [] ran"
check "which the log says" "$(grep -c "can't use the skill blender from a/one: SkillSpector" "$tmp/log")" 1
echo 2.14.0 >"$tmp/scanner"
eval "skill_fetch() $(declare -f fetch_for_real | tail -n +2)"

# More skills than a call is given: id-0 and id-1 are the oldest, and the only ones read.
fresh
jq -nc '[range(104) | {id: "id-\(.)", source: "o/r", skillId: "s\(.)", name: "s\(.)", description: "", status: "active",
  scan: {verdict: "SAFE"}, lastUsedAt: null}] | reverse
  | map(if .id == "id-0" then .lastUsedAt = "2027-01-02T00:00:00.000Z"
    elif .id == "id-1" then .lastUsedAt = "2027-01-03T00:00:00.000Z" else . end)' >"$tmp/library"
picks ""
castle
first_run
check "a library too large for a call gives it the most recently used first, then the newest" \
  "$(jq -c '[.library | length, .[0].id, .[1].id, .[2].id, .[99].id]' "$tmp/asked/pick.in")" \
  '[100,"id-1","id-0","id-103","id-6"]'
check "without saying when" "$(jq -c '.library[0] | keys' "$tmp/asked/pick.in")" '["description","id","name"]'

fresh
jq -nc '[range(3) | {id: "id-\(.)", source: "o/r", skillId: "s\(.)", name: "s\(.)", description: "", status: "active",
  scan: {verdict: "SAFE"}}]' >"$tmp/library"
picks "id-2 id-0 id-1" "blender"
found a/one/blender:5000
first_run
check "two skills at most, in the call's order" "$(grep '^link' "$tmp/events" | paste -sd ,) $(count search)" \
  "link x id-2,link x id-0 0"
check "and a query left over is recorded as such" "$(search .outcome)" "not searched: the ticket already got 2 skills"

# --- Newer versions of the library's skills (the check itself: skill-requests-test.sh) ---

fresh
touch "$tmp/checks"
found a/one/blender:5000
shortlists a/one/blender
first_run
check "a skill just downloaded by a loop is not checked" "$(count check)" 0
a_day_later
echo 0123456789abcdef0123456789abcdef01234567 >"$tmp/head"
picks "id-blender"
ticket y "Another one"
first_run y
check "one the call names is checked, once it is linked" "$(events) $(offered) $(ran)" \
  "claude pick,link y id-blender,check a/one id-blender ran"
check "and the library told" "$(jq -c '.[0].checked' "$tmp/library")" \
  '{"remoteHead":"0123456789abcdef0123456789abcdef01234567"}'
picks "" blender
ticket z "And one more"
first_run z
check "not again the same day" "$(events)" "claude pick,claude shortlist,link z id-blender"
a_day_later
ticket z "And one more"
first_run z
check "one a search finds is checked too" "$(events)" "claude pick,claude shortlist,link z id-blender,check a/one"
a_day_later
echo fedcba9876543210fedcba9876543210fedcba98 >"$tmp/head"
touch "$tmp/npx-hangs"
ticket z "And one more"
started=$SECONDS
SKILL_FIND_TIMEOUT=3 first_run z
check "a check that hangs holds the run up no longer than SKILL_FIND_TIMEOUT" \
  "$( ((SECONDS - started < 20)) && echo soon) $(offered) $(ran) $(quarantines)" "soon id-blender ran 0"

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

# --- Deep scans ---

fresh
deep_scans true
found a/a/s1:5000 a/a/s2:5000 a/a/s3:5000
shortlists a/a/s1 a/a/s2 a/a/s3
echo CAUTION >"$tmp/scans-as/s1"
echo DO_NOT_INSTALL >"$tmp/reads-as/s2"
first_run
check "only what the static scan finds safe is read by Claude, and used if that says SAFE too" "$(events | cut -d, -f3-)" \
  "fetch s1,scan s1,record s1 held,fetch s2,scan s2,read s2,record s2 blocked,fetch s3,scan s3,read s3,record s3 active"
check "once, as the run finds a deep scan" "$(offered) $(jq -r 'map(.scan.llm) | join(" ")' "$tmp/library")" \
  "id-s3 false true true"
fresh
found a/a/s1:5000
shortlists a/a/s1
first_run
check "switched off, the static scan is the scan" \
  "$(events | cut -d, -f3-) $(offered) $(jq -c '.[0].scan | [.verdict, .llm, .complete, .error]' "$tmp/library")" \
  'fetch s1,scan s1,record s1 active id-s1 ["SAFE",false,true,null]'
castle
deep_scans true
picks "id-s1"
first_run
check "switched on later, a skill in use is read before it is next given to a ticket" "$(events) $(offered)" \
  "claude pick,link x id-s1,scan s1,read s1,report id-s1 active id-s1"
castle
first_run
check "and only then" "$(events) $(offered)" "claude pick,link x id-s1 id-s1"
rm "$tmp/skill-settings"
castle
picks "" other
found a/a/s2:5000
shortlists a/a/s2
first_run
check "a board that doesn't say has them on" "$(events | cut -d, -f3-) $(offered)" \
  "fetch s2,scan s2,read s2,record s2 active id-s2"

fresh
deep_scans true
found a/a/s1:5000 a/a/s2:5000
shortlists a/a/s1 a/a/s2
echo failed >"$tmp/reads-as/s1"
first_run
check "when Claude can't be used, the skill is held and no other is tried" "$(events | cut -d, -f3-) $(offered) $(ran)" \
  "fetch s1,scan s1,read s1,record s1 held  ran"
check "its scan is the static one, and says so" "$(jq -c '.[0].scan | [.verdict, .llm, .complete, .error]' "$tmp/library")" \
  '["SAFE",false,false,"3 of 3 checks by Claude failed, as they do when its usage limit is reached."]'
check "and so does the search, which can be made again" "$(search .outcome)" \
  "failed: the deep scan of a/a/s1 did not finish, so no other was tried: 3 of 3 checks by Claude failed, as they do when its \
usage limit is reached."
check "nothing is left in quarantine" "$(quarantines)" 0
rm "$tmp/reads-as/s1"
castle
first_run
check "it isn't tried again the same day" "$(events | cut -d, -f3-)" "fetch s2,scan s2,read s2,record s2 active"
jq -c 'map(if .id == "id-s1" then .scan.scannedAt = (now - 90000 | todate) else . end)' "$tmp/library" >"$tmp/older" &&
  mv "$tmp/older" "$tmp/library"
mkdir -p "$tmp/github/a/a/s1" && skill_copy=$tmp/github/a/a
printf -- '---\nname: s1\ndescription: d\n---\n' >"$skill_copy/s1/SKILL.md"
(cd "$skill_copy" && git init --quiet . && git add -A && git commit --quiet -m s && git config uploadpack.allowAnySHA1InWant true)
at=$(git -C "$skill_copy" rev-parse HEAD)
jq -c --arg at "$at" 'map(if .id == "id-s1" then .ref = $at else . end)' "$tmp/library" >"$tmp/older" &&
  mv "$tmp/older" "$tmp/library"
git config --global "url.file://$tmp/github/.insteadOf" https://github.com/
castle
shortlists a/a/s1 a/a/s2
skill_run() { shift && local home=$1 && shift && (HOME=$home GIT_ALLOW_PROTOCOL=file TMPDIR=$home "$@"); }
first_run
check "but a day later, at the library's commit" "$(events | cut -d, -f3-) $(offered)" \
  "scan s1,read s1,report id-s1 active,link x id-s1 id-s1"
eval "$(sed -n '/^skill_run() {$/,/^}$/p' "$here/skills.sh")"

fresh
deep_scans true
found a/a/s1:5000 a/a/s2:5000
shortlists a/a/s1 a/a/s2
echo hangs >"$tmp/reads-as/s1"
SKILL_DEEP_SCAN_TIMEOUT=1
first_run
SKILL_DEEP_SCAN_TIMEOUT=180
check "so it goes for one that takes too long" \
  "$(events | cut -d, -f3-) $(jq -r '.[0].scan.error' "$tmp/library")" \
  "fetch s1,scan s1,read s1,record s1 held Claude didn't finish reading it within 1 seconds."
fresh
deep_scans true
found a/a/s1:5000
shortlists a/a/s1
echo hangs >"$tmp/reads-as/s1"
SKILL_FIND_TIMEOUT=4
first_run
SKILL_FIND_TIMEOUT=300
check "but cut off by the finder's own time, the skill isn't recorded at all" \
  "$(jq length "$tmp/library") $(ran) $(search .outcome | cut -d'(' -f1)" \
  "0 ran failed: 1 candidate, none scanned SAFE "

# --- For a later run that asks ---

fresh
found a/one/blender:5000
shortlists a/one/blender
skill_finder x find_skills x blender >"$tmp/log" 2>&1
check "find_skills alone, for a query" "$(search '"\(.query) \(.picked)"') $(cat "$tmp/links/x")" "blender id-blender id-blender"
exit $fail
