#!/usr/bin/env bash
# Checks that the loop fetches and scans the skills people ask for, and scans them again, against a real board server with
# a fake `skills` CLI, GitHub and SkillSpector: bash scripts/agent-loop/skill-requests-test.sh (after npm install)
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
  ULTRAKANBAN_DB=:memory: ULTRAKANBAN_ATTACHMENTS=$tmp/attachments PORT=$port \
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
BOARD=$(api POST /boards '{"name": "Skills"}' | jq -er .id) || exit 1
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

AGENT=claude LOOP_ACTOR=claude-loop STATE_DIR=$tmp/state SKILLS_DIR=$tmp/skills
# shellcheck source=board.sh
source "$here/board.sh"
# shellcheck source=skills.sh
source "$here/skills.sh"
# fulfil: a round's look at the requests, with what it logs in $tmp/log.
fulfil() {
  rm -f "$tmp/downloads"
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
