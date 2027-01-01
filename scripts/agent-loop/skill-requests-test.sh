#!/usr/bin/env bash
# Checks that the loop fetches and scans the skills people ask for, scans them again, and replaces them with newer versions,
# against a real board server with a fake `skills` CLI, GitHub and SkillSpector: bash scripts/agent-loop/skill-requests-test.sh (after npm install)
set -uo pipefail
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
repo=$(cd "$here/../.." && pwd)
tmp=$(mktemp -d) || exit 1
server=
# The copies are read-only.
trap '[[ -z $server ]] || kill "$server" 2>/dev/null; chmod -R u+w "$tmp"; rm -rf "$tmp"' EXIT
export GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_GLOBAL=$tmp/gitconfig no_proxy=127.0.0.1
printf '[init]\n\tdefaultBranch = main\n[user]\n\tname = Someone\n\temail = someone@example.com\n' >"$GIT_CONFIG_GLOBAL"
real_git=$(command -v git)
mkdir -p "$tmp/bin" "$tmp/state"

fail=0
check() {
  if [[ $2 == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: want '$3', got '$2'"; fail=1; fi
}

# --- The board ---

KANBAN=
for _ in 1 2 3 4 5; do
  port=$((20000 + RANDOM % 20000))
  ULTRAKANBAN_DB=$tmp/board.db ULTRAKANBAN_ATTACHMENTS=$tmp/attachments PORT=$port \
    "$repo/node_modules/.bin/tsx" "$repo/server/index.ts" >"$tmp/server.log" 2>&1 &
  server=$!
  for _ in {1..100}; do
    kill -0 "$server" 2>/dev/null || break
    if grep -q "listening on .*:$port/" "$tmp/server.log"; then KANBAN=http://127.0.0.1:$port && break; fi
    sleep 0.1
  done
  [[ -z $KANBAN ]] || break
  kill "$server" 2>/dev/null
done
if [[ -z $KANBAN ]]; then echo "FAIL the board server doesn't start: $(cat "$tmp/server.log")" && exit 1; fi

# api <method> <path> [body] [actor]: a request as a person, unless an actor is given.
api() {
  curl -sf -X "$1" "$KANBAN/api$2" -H 'Content-Type: application/json' -H "X-Actor: ${4:-someone}" ${3:+-d "$3"}
}
BOARD=$(api POST /boards '{"name": "Skills", "columns": ["Todo"]}' | jq -er .id) || exit 1
# finds <true|false>: the board's "Find skills for use cases".
finds() { api PATCH "/boards/$BOARD" "{\"agentFindSkills\": $1}" >/dev/null && refresh_board; }
# add <skillId>: asks for a skill by hand, setting $id.
add() { id=$(api POST /skills "{\"source\": \"owner/repo\", \"skillId\": \"$1\"}" | jq -er .id); }
# field <jq filter>: of the skill $id as the board has it.
field() { api GET "/skills/$id" | jq -r "$1"; }
rescan() { api PATCH "/skills/$id" '{"rescan": true}' >/dev/null; }

# --- The fakes ---

origin=$tmp/github/owner/repo
mkdir -p "$origin" && "$real_git" init --quiet "$origin" && "$real_git" -C "$origin" config uploadpack.allowAnySHA1InWant true
# publish <name> <text>: a new commit of the repository with this skill.
publish() {
  mkdir -p "$origin/$1"
  printf -- '---\nname: %s\ndescription: Use %s.\n---\n\n# %s\n\n%s\n' "$1" "$1" "$1" "$2" >"$origin/$1/SKILL.md"
  "$real_git" -C "$origin" add -A && "$real_git" -C "$origin" commit --quiet -m "$1" || exit 1
}
head_of() { "$real_git" -C "$origin" rev-parse HEAD; }

# The skills CLI installs what the repository's newest commit has. Slow when $tmp/slow exists.
cat >"$tmp/bin/npx" <<STUB
#!/usr/bin/env bash
echo "npx \$6" >>"$tmp/downloads"
[[ ! -e "$tmp/slow" ]] || sleep 2
[[ -d "$origin/\$6" ]] || { echo "No matching skills found for: \$6" >&2; exit 1; }
mkdir -p .claude/skills && cp -a "$origin/\$6" ".claude/skills/\$6"
printf '{"skills":{"%s":{"commit":"%s"}}}' "\$6" "\$("$real_git" -C "$origin" rev-parse HEAD)" >skills-lock.json
STUB
cat >"$tmp/bin/git" <<STUB
#!/usr/bin/env bash
if [[ " \$* " == *" https://github.com/"* ]]; then echo "git \${@: -1}" >>"$tmp/downloads"; fi
GIT_ALLOW_PROTOCOL=file exec "$real_git" "\${@/#https:\/\/github.com\//file://$tmp/github/}"
STUB
cat >"$tmp/bin/skillspector" <<STUB
#!/usr/bin/env bash
if [[ \$1 == --version ]]; then echo "SkillSpector v99.0.0"; exit; fi
args=\$*
while [[ \$1 != --output ]]; do shift; done
if [[ " \$args " != *" --no-llm "* ]]; then echo read >>"$tmp/reads" && cp "$tmp/deep-report" "\$2" && exit 0; fi
echo scan >>"$tmp/scans"
[[ ! -e "$tmp/report" ]] || cp "$tmp/report" "\$2"
exit "\$(cat "$tmp/exit")"
STUB
chmod +x "$tmp/bin/"*
export PATH=$tmp/bin:$PATH

# scans_as <verdict>: what SkillSpector says from now on; with "broken", that it fails.
scans_as() {
  rm -f "$tmp/report"
  if [[ $1 == broken ]]; then echo 2 >"$tmp/exit" && return; fi
  if [[ $1 == SAFE ]]; then echo 0 >"$tmp/exit"; else echo 1 >"$tmp/exit"; fi
  jq -n --arg verdict "$1" '{execution_successful: true, analysis_completeness: {is_complete: true},
    risk_assessment: {score: 10, severity: "LOW", recommendation: $verdict},
    metadata: {llm_requested: false, skillspector_version: "99.0.0"}, issues: []}' >"$tmp/report"
}
# reads_as <verdict> [how many of 3 checks by Claude worked]: what the deep scan of a SAFE skill says from now on.
reads_as() {
  jq --argjson ok "${2:-3}" --arg verdict "$1" '.metadata += {llm_requested: true, llm_available: true, llm_calls_attempted: 3,
    llm_calls_succeeded: $ok} | .risk_assessment.recommendation = $verdict' "$tmp/report" >"$tmp/deep-report"
}
# deep_scans <true|false>: the library's switch.
deep_scans() { api PUT /skills/settings "{\"deepScan\": $1}" >/dev/null; }
downloads() { [[ -e $tmp/downloads ]] && paste -sd , "$tmp/downloads"; }

# --- The loop ---

AGENT=claude LOOP_ACTOR=claude-loop worker=claude/opus/high STATE_DIR=$tmp/state SKILLS_DIR=$tmp/skills
# shellcheck source=board.sh
source "$here/board.sh"
# shellcheck source=skills.sh
source "$here/skills.sh"
# fulfil: a round's look at the requests, with what it logs in $tmp/log.
fulfil() {
  rm -f "$tmp/downloads" "$tmp/scans"
  refresh_board
  fulfil_skills >"$tmp/log" 2>&1
}
leftovers() { find "$STATE_DIR/tmp" -mindepth 1 2>/dev/null | wc -l; }

publish safe "Harmless." && publish risky "Risky."
first=$(head_of)

scans_as SAFE
deep_scans false
add safe
safe=$id
fulfil
check "a loop whose board doesn't find skills does nothing" "$(downloads)/$(field '"\(.status) \(.error)"')" "/requested null"

finds true
fulfil
check "a request is fetched at the newest commit" "$(downloads)" "npx safe"
check "and is active once it scans SAFE" "$(field '"\(.status) \(.ref) \(.scan.verdict) \(.error)"')" \
  "active $first SAFE null"
check "with what the skill says of itself" "$(field '"\(.name) \(.description)"')" "safe Use safe."
check "and placed" "$(skill_copy_ok "$id" "$(field .contentHash)" && echo placed)" placed
check "leaving nothing in the state directory" "$(leftovers)" 0
fulfil
check "a skill that is done isn't fetched again" "$(downloads)" ""

scans_as CAUTION
add risky
fulfil
check "one that scans CAUTION is held" "$(field '"\(.status) \(.scan.verdict)"')" "held CAUTION"
check "and not placed" "$([[ -e $SKILLS_DIR/$id ]] && echo placed)" ""

add missing
fulfil
check "a failed fetch leaves its reason on the skill" \
  "$(field '"\(.status) \(.error | test("can.t fetch missing .*No matching skills found for: missing"))"')" "requested true"
fulfil
check "which isn't tried again by itself" "$(downloads)" ""
publish missing "Here now." && scans_as SAFE
add missing
check "asking for it again drops the reason" "$(field .error)" null
fulfil
check "and it is fetched" "$(downloads)/$(field '"\(.status) \(.error)"')" "npx missing/active null"

publish flaky "Flaky." && scans_as broken
add flaky
fulfil
check "a failed scan leaves its reason on the skill" "$(field '"\(.status) \(.error | test("the scan failed"))"')" \
  "requested true"
scans_as SAFE && rescan
fulfil
check "which \"Scan again\" clears too" "$(field '"\(.status) \(.error)"')" "active null"

# --- Rescans ---

id=$safe
ref=$(field .ref) hash=$(field .contentHash) scanned=$(field .scan.scannedAt)
publish safe "A newer version."
sleep 1
scans_as CAUTION && rescan
fulfil
check "a rescan fetches the recorded commit, not the newest" "$(downloads)" "git $ref"
check "scans the same content again" \
  "$(field "\"\(.ref == \"$ref\") \(.contentHash == \"$hash\") \(.scan.scannedAt > \"$scanned\")\"")" "true true true"
check "and the board decides the status again" "$(field '"\(.status) \(.scan.verdict) \(.rescanRequestedAt)"')" \
  "held CAUTION null"
scans_as SAFE && rescan
prune_skills >/dev/null
fulfil
check "active again after a SAFE one, and placed" \
  "$(field .status) $(skill_copy_ok "$id" "$hash" && echo placed)" "active placed"
scans_as broken && rescan
fulfil
check "a failed rescan keeps the status and scan, and says why" \
  "$(field '"\(.status) \(.scan.verdict) \(.rescanRequestedAt) \(.error | test("the scan failed"))"')" \
  "active SAFE null true"

# --- Deep scans ---

scan_is() { field '"\(.status) \(.scan.verdict) \(.scan.llm) \(.scan.complete) \(.scan.error)"'; }
api PUT /skills/settings '{"deepScan": true}' claude-loop >/dev/null
check "a loop can't switch the deep scan on or off" "$(api GET /skills/settings | jq -c .)" '{"deepScan":false}'
scans_as SAFE && rescan
fulfil
check "switched off, the static scan is the scan" "$(scan_is) $(cat "$tmp/reads" 2>/dev/null)" "active SAFE false true null "
deep_scans true
reads_as CAUTION && rescan
fulfil
check "switched on, Claude's say is the scan" "$(scan_is)" "held CAUTION true true null"
reads_as SAFE && rescan
fulfil
check "and SAFE is used" "$(scan_is) $(skill_copy_ok "$id" "$hash" && echo placed)" "active SAFE true true null placed"
reads_as SAFE 0 && rescan
fulfil
check "a deep scan that Claude couldn't make holds the skill, and says why" "$(scan_is)" \
  "held SAFE false false 3 of 3 checks by Claude failed, as they do when its usage limit is reached."
reads_as SAFE && rescan
echo $(($(date +%s) + 600)) >"$(model_pause_file haiku)"
fulfil
check "a request waits out a usage limit the loop knows of" "$(downloads)/$(field '.rescanRequestedAt != null')" "/true"
rm "$(model_pause_file haiku)"
fulfil
check "and is then made" "$(scan_is)" "active SAFE true true null"
deep_scans false

# --- Newer versions ---

# What checking costs: "git HEAD" is an ls-remote, "npx" a download, and then the scans.
cost() { echo "$(downloads)/$(cat "$tmp/scans" 2>/dev/null | wc -l)"; }
# a_day_later: every skill was last checked more than 24 hours ago.
a_day_later() {
  node --disable-warning=ExperimentalWarning -e 'const { DatabaseSync } = require("node:sqlite")
    const db = new DatabaseSync(process.argv[1], { timeout: 5000 })
    db.prepare("UPDATE skills SET checked_at = ?").run(new Date(Date.now() - 25 * 3600e3).toISOString())' "$tmp/board.db"
}
check_update() { api PATCH "/skills/$id" '{"checkUpdate": true}' >/dev/null; }
new_ticket() { api POST "/boards/$1/tickets" "{\"title\": \"$2\"}" | jq -er .id; }
# given: a ticket gets the skill from the library, as the finder gives it, and its run is about to start.
given() {
  rm -f "$tmp/downloads" "$tmp/scans"
  {
    skill_finder "$ticket" skill_link "$ticket" "$id" ""
    sync_skills "$ticket"
  } >"$tmp/log" 2>&1
}
says() { grep -c "$1" "$SKILLS_DIR/$id/SKILL.md" 2>/dev/null; }

ticket=$(new_ticket "$BOARD" "Mine")
other_board=$(api POST /boards '{"name": "Other", "columns": ["Todo"]}' | jq -er .id)
api PATCH "/boards/$other_board" '{"agentFindSkills": true}' >/dev/null
theirs=$(new_ticket "$other_board" "Theirs")

publish current "First." && scans_as SAFE && add current && fulfil
first=$(head_of)
check "a skill just fetched counts as checked" "$(field '"\(.remoteHead) \(.checkedAt != null)"')" "$first true"
given
check "so a ticket that gets it costs nothing" "$(cost)" "/0"
a_day_later && given
check "an unchanged repository costs one ls-remote" "$(cost)" "git HEAD/0"
check "and the run gets the skill" "${skills_offered[*]}" "$id"
given
check "once in 24 hours" "$(cost)" "/0"

publish unrelated "Another skill." && a_day_later && given
check "a changed repository with the same skill costs one fetch and no scan" "$(cost)" "git HEAD,npx current/0"
check "and its newest commit is recorded" "$(field '"\(.remoteHead) \(.ref) \(.replacedAt)"')" "$(head_of) $first null"
a_day_later && given
check "so that the next check is an ls-remote again" "$(cost)" "git HEAD/0"

# A SAFE one.
publish current "Second." && a_day_later
api POST "/tickets/$theirs/skills" "{\"skill\": \"$id\"}" claude-loop >/dev/null
given
check "a newer version costs one fetch and one scan" "$(cost)" "git HEAD,npx current/1"
check "one that scans SAFE replaces the skill, which stays active" \
  "$(field '"\(.status) \(.ref) \(.remoteHead) \(.replacedAt != null) \(.skillMd | test("Second"))"')" \
  "active $(head_of) $(head_of) true true"
check "and the copy, before this very run" "$(says Second) ${skills_offered[*]}" "1 $id"
check "which is the library's content" "$(skill_copy_ok "$id" "$(field .contentHash)" && echo same)" same
rm -f "$tmp/downloads" "$tmp/scans"
sync_skills "$theirs" >/dev/null 2>&1
check "another board's run has it too, with nothing fetched" "$(cost) ${skills_offered[*]}" "/0 $id"
(
  SKILLS_DIR=$tmp/elsewhere
  sync_skills "$theirs" >/dev/null 2>&1
  check "a loop on another machine fetches that version before its run" "$(cost) $(says Second)" "git $(head_of)/1 1"
  exit $fail
) || fail=1
check "nothing is left in the state directory" "$(leftovers)" 0

# One that isn't.
taken=$(head_of) hash=$(field .contentHash)
publish current "Third." && a_day_later && scans_as CAUTION && given
check "one that scans CAUTION is not taken" "$(cost) $(field '"\(.status) \(.ref) \(.contentHash) \(.scan.verdict)"')" \
  "git HEAD,npx current/1 active $taken $hash SAFE"
check "the run gets the current version" "$(says Second) ${skills_offered[*]}" "1 $id"
check "what was skipped is stored" \
  "$(field '"\(.skippedUpdate | "\(.ref) \(.verdict) \(.score) \(.complete)") \(.remoteHead) \(.error)"')" \
  "$(head_of) CAUTION 10 true $(head_of) null"
a_day_later && given
check "and the same commit isn't fetched again" "$(cost)" "git HEAD/0"
scans_as SAFE && jq '.analysis_completeness.is_complete = false' "$tmp/report" >"$tmp/partial" && mv "$tmp/partial" "$tmp/report"
publish current "Fourth." && a_day_later && given
check "nor is one whose scan is incomplete" "$(says Second) $(field '"\(.contentHash) \(.skippedUpdate.complete)"')" \
  "1 $hash false"
publish current "Fifth." && a_day_later && scans_as SAFE && given
check "a later one that scans SAFE is, and clears what was skipped" \
  "$(says Fifth) $(field '"\(.status) \(.skippedUpdate)"')" "1 active null"

# What goes wrong.
publish current "Sixth." && a_day_later && scans_as broken && given
check "a scan that fails leaves the skill in use, and says why" \
  "$(says Fifth) ${skills_offered[*]} $(field '"\(.status) \(.error | test("the scan failed")) \(.skippedUpdate)"')" \
  "1 $id active true null"
given
check "and isn't tried again the same day" "$(cost)" "/0"
mv "$tmp/github" "$tmp/gone" && a_day_later && given
check "without GitHub the run has the skill as it is" "$(cost) $(says Fifth) ${skills_offered[*]}" "git HEAD/0 1 $id"
mv "$tmp/gone" "$tmp/github"
a_day_later && SKILL_FIND_TIMEOUT=300 && skill_deadline=$((SECONDS + 10))
rm -f "$tmp/downloads" && skill_update "$id" >/dev/null 2>&1
check "with little of the finder's time left, it waits for the next ticket" "$(cost)" "/0"
unset skill_deadline


# With the deep scan on.
deep_scans true
scans_as SAFE && reads_as SAFE && given
check "a newer version that Claude finds safe too replaces the skill" \
  "$(says Sixth) $(field '"\(.status) \(.scan.llm)"')" "1 active true"
publish current "Deeper." && reads_as SAFE 0 && a_day_later && given
check "when Claude can't be used for the deep scan, the check failed and skips nothing" \
  "$(cost) $(says Sixth) $(field '"\(.status) \(.error | test("checks by Claude failed")) \(.skippedUpdate)"')" \
  "git HEAD,npx current/1 1 active true null"
a_day_later && echo $(($(date +%s) + 600)) >"$(model_pause_file haiku)" && given
check "while its usage is out, the newer version waits" "$(cost) ${skills_offered[*]}" "git HEAD/0 $id"
rm "$(model_pause_file haiku)"
reads_as CAUTION && given
check "one that Claude finds unsafe is not taken" \
  "$(cost) $(says Sixth) $(field '"\(.status) \(.skippedUpdate.verdict)"')" "git HEAD,npx current/1 1 active CAUTION"
deep_scans false
publish unrelated "Another change."

# What a person asks for.
scans_as SAFE && a_day_later && check_update && fulfil
check "\"Check for update\" is served once a round" \
  "$(cost) $(says Deeper) $(field '"\(.updateRequestedAt) \(.error)"')" "git HEAD,npx current/1 1 null null"
fulfil
check "and then done" "$(cost)" "/0"
publish current "Seventh." && a_day_later
api POST /skills '{"source": "owner/repo", "skillId": "current"}' >/dev/null && fulfil
check "adding a skill the library has checks it too" "$(cost) $(says Seventh)" "git HEAD,npx current/1 1"

publish current "Eighth." && a_day_later && check_update
api PATCH "/skills/$id" '{"enabled": false}' >/dev/null && fulfil
check "a skill that is off is replaced and stays off" "$(field '"\(.status) \(.skillMd | test("Eighth"))"')" "disabled true"

publish shaky "First." && scans_as CAUTION && add shaky && fulfil
publish shaky "Second." && a_day_later && scans_as SAFE && check_update && fulfil
check "a held one whose newer version scans SAFE is active, and placed" "$(field .status) $(says Second)" "active 1"

publish shaky "Third." && a_day_later && check_update
touch "$tmp/slow" && rm -f "$tmp/downloads" "$tmp/scans"
refresh_board
fulfil_skills >/dev/null 2>&1 &
fulfil_skills >/dev/null 2>&1 &
wait $(jobs -p | grep -vx "$server")
rm "$tmp/slow"
check "two loops at once check a skill once" "$(cost) $(says Third)" "git HEAD,npx shaky/1 1"

# --- What stops a request ---

scans_as SAFE
publish other "Other." && add other
exec 5>"$SKILLS_DIR/.lock" && flock 5
fulfil
check "nothing is done while another loop has the lock" "$(downloads)/$(field '"\(.status) \(.error)"')" "/requested null"
exec 5>&-
touch "$tmp/slow"
rm -f "$tmp/downloads"
refresh_board
fulfil_skills >/dev/null 2>&1 &
fulfil_skills >/dev/null 2>&1 &
wait $(jobs -p | grep -vx "$server")
rm "$tmp/slow"
check "two loops at once fetch a request once" "$(downloads)/$(field .status)" "npx other/active"
rm -f "$tmp/downloads"
skill_fulfil "$id" >/dev/null 2>&1
check "one that another loop did since the list was read isn't fetched" "$(downloads)" ""

publish odd "Odd." && add odd
(
  skill_meta() { echo '{}'; }
  fulfil
)
check "a scan the board doesn't take is an error, not a fetch every round" \
  "$(field '"\(.status) \(.error)"')" "requested the board didn't take the scan (HTTP status 400)"

publish unscanned "Unscanned." && add unscanned
mv "$tmp/bin/skillspector" "$tmp/skillspector"
rm -f "$tmp/downloads"
refresh_board
PATH=$tmp/bin:/usr/bin:/bin
if command -v skillspector >/dev/null; then
  echo "skip without a scanner: there is one in /usr/bin"
else
  fulfil_skills >/dev/null 2>&1
  check "without the scanner, the request says so, and nothing is fetched" "$(downloads)/$(field .error)" \
    "/SkillSpector isn't installed on the agent's machine"
fi

check "the loop looks once a round" "$(grep -c '^  fulfil_skills$' "$here/../agent-loop.sh")" 1
exit $fail
