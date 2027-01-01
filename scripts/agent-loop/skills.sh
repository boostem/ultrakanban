# Skills from others (skills.sh, GitHub): downloading one into quarantine and scanning it with NVIDIA SkillSpector.
# Part of agent-loop.sh, which sources it. setup.sh and deploy/agents.Dockerfile source it too, for the versions below,
# so sourcing it only sets variables and functions.
#
# Everything here treats a skill as hostile: it is only ever read, never run or sourced, and a skill that couldn't be
# fetched whole or scanned is never used.

# The only place these two versions are set (skills-test.sh fails when another file has its own). After changing one, run
#   bash scripts/agent-loop/skills-test.sh
# with that version of SkillSpector installed (uv tool install --python 3.13 skillspector==<version>): it then also
# scans skill-fixtures/ for real, which shows whether the report and the verdicts are still what skill_scan expects.
# For the skills CLI, check the flags skill_fetch passes against `npx skills@<version> add --help` too.
SKILLSPECTOR_VERSION=2.14.0
SKILLS_CLI_VERSION=1.13.1

# How long fetching and scanning one skill may take, and the largest skill that is accepted.
SKILL_FETCH_TIMEOUT=${SKILL_FETCH_TIMEOUT:-180}
SKILL_SCAN_TIMEOUT=${SKILL_SCAN_TIMEOUT:-300}
SKILL_MAX_FILES=200
SKILL_MAX_BYTES=$((5 * 1024 * 1024))

# ultrakanban's own YARA rules, which SkillSpector applies next to its own.
SKILL_RULES=$(dirname "$(readlink -f "${BASH_SOURCE[0]}")")/skill-rules

skill_error() { echo "skills: $*" >&2; }

# Runs a command with none of this environment but PATH and the proxy settings, so no token or key reaches it, and with
# the given directory as its home and for its temporary files: `skill_run <seconds> <home> <command...>`.
skill_run() {
  local limit=$1 home=$2 name keep=()
  shift 2
  for name in http_proxy https_proxy no_proxy HTTP_PROXY HTTPS_PROXY NO_PROXY SSL_CERT_FILE NODE_EXTRA_CA_CERTS; do
    [[ -z ${!name:-} ]] || keep+=("$name=${!name}")
  done
  timeout -k 10 "$limit" env -i PATH="$PATH" HOME="$home" TMPDIR="$home" LANG=C.UTF-8 ${keep[@]+"${keep[@]}"} \
    DISABLE_TELEMETRY=1 npm_config_ignore_scripts=true npm_config_update_notifier=false \
    GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 GIT_ALLOW_PROTOCOL=https GIT_LFS_SKIP_SMUDGE=1 "$@" </dev/null
}

# One field of a SKILL.md's frontmatter, as text: `skill_field <file> <key>`. Reads the YAML skills use for it: plain and
# quoted values, also over several lines, and | and > blocks.
skill_field() {
  LC_ALL=C awk -v key="$2" '
    { sub(/\r$/, "") }
    NR == 1 { sub(/^\357\273\277/, ""); if ($0 !~ /^---[ \t]*$/) exit; next }
    /^(---|\.\.\.)[ \t]*$/ { exit }
    found && /^[^ \t]/ { exit }
    found {
      sub(/^[ \t]+/, "")
      value = value (value == "" ? "" : literal ? "\n" : " ") $0
      next
    }
    index($0, key ":") == 1 {
      found = 1
      value = substr($0, length(key) + 2)
      sub(/^[ \t]+/, "", value)
      if (value ~ /^[|>][-+0-9]*[ \t]*(#.*)?$/) { block = 1; literal = value ~ /^\|/; value = "" }
    }
    END {
      sub(/[ \t\n]+$/, "", value)
      if (!block && value ~ /^".*"$/) {
        value = substr(value, 2, length(value) - 2)
        gsub(/\\"/, "\"", value)
      } else if (!block && value ~ /^\047.*\047$/) {
        value = substr(value, 2, length(value) - 2)
        gsub(/\047\047/, "\047", value)
      } else if (!block) sub(/[ \t]+#.*$/, "", value)
      printf "%s", value
    }' "$1"
}

# Whether a fetched directory may be looked at further: a SKILL.md, files and directories only (a symlink could point at
# this machine's own files), and not too many or too large.
skill_acceptable() {
  local dir=$1 odd files bytes
  if [[ -L $dir || ! -d $dir ]]; then
    skill_error "nothing was fetched"
    return 1
  fi
  odd=$(find "$dir" ! -type f ! -type d -print -quit) || return 1
  if [[ -n $odd ]]; then
    skill_error "refused: it has a symlink or special file (${odd#"$dir/"})"
    return 1
  fi
  if [[ ! -f $dir/SKILL.md ]]; then
    skill_error "refused: it has no SKILL.md"
    return 1
  fi
  read -r files bytes < <(find "$dir" -type f -printf '%s\n' | awk '{ n++; s += $1 } END { printf "%d %.0f\n", n, s }')
  if ((files > SKILL_MAX_FILES || bytes > SKILL_MAX_BYTES)); then
    skill_error "refused: $files files, $bytes bytes (at most $SKILL_MAX_FILES and $SKILL_MAX_BYTES)"
    return 1
  fi
}

# Gets the skill with the skills CLI into the empty directory $work, as $found and its $commit (see skill_fetch).
skill_from_cli() {
  (cd "$work" && skill_run "$SKILL_FETCH_TIMEOUT" "$home" npx --yes "skills@$SKILLS_CLI_VERSION" \
    add "$source" --skill "$id" -a claude-code --copy -y) >"$home/log" 2>&1 || return 1
  found=$work/.claude/skills/$id
  commit=$(jq -r --arg id "$id" '.skills[$id].commit // empty' "$work/skills-lock.json" 2>/dev/null)
}

# The same at the commit $ref, which the CLI can't be given: from a shallow clone, the directory whose SKILL.md has the
# skill's name, as the CLI finds it. Of several (copies for other agents), the one nearest the top.
skill_from_git() {
  local file
  # Each git command gets what is left of the time together.
  skill_run "$SKILL_FETCH_TIMEOUT" "$home" bash -c '
    git init --quiet "$1" && cd "$1" &&
      git fetch --quiet --depth 1 --no-tags "https://github.com/$2" "$3" && git checkout --quiet --detach FETCH_HEAD
  ' fetch "$work" "$source" "$ref" >"$home/log" 2>&1 || return 1
  commit=$(git -C "$work" rev-parse HEAD) || return 1
  rm -rf "$work/.git"
  while IFS= read -r -d '' file; do
    [[ $(skill_field "$file" name) == "$id" ]] || continue
    found=${file%/SKILL.md}
    break
  done < <(find "$work" -type f -name SKILL.md -printf '%d %p\0' | LC_ALL=C sort -z -n | sed -z 's/^[0-9]* //')
}

# Downloads one skill into a quarantine directory of its own, installing it nowhere:
#   skill_fetch <source> <skillId> [ref]
# The source is a GitHub repository (owner/repo) and the ref a full commit id; without one it gets the newest version.
# Prints the skill's directory, a tab and the commit it is from. The directory is in <quarantine>/skill/, which the
# caller removes once done with it (skill_discard <dir>). Fails, leaving nothing behind, for a skill it refuses.
skill_fetch() {
  local source=$1 id=$2 ref=${3:-} quarantine home work found='' commit=''
  # Stricter than GitHub's names: nothing that climbs out of a directory or reads as an option.
  if [[ ! $source =~ ^[A-Za-z0-9_.-]+/[A-Za-z0-9_.-]+$ || $source =~ ^[.-] || $source =~ /(-.*|\.+)$ ]]; then
    skill_error "refused: the source is not a GitHub repository (owner/repo)"
    return 1
  fi
  if [[ ! $id =~ ^[A-Za-z0-9_.-]+$ || $id =~ ^[.-] ]]; then
    skill_error "refused: not a skill's name"
    return 1
  fi
  if [[ -n $ref && ! $ref =~ ^[0-9a-f]{40}$ ]]; then
    skill_error "refused: the ref is not a full commit id"
    return 1
  fi
  mkdir -p "$STATE_DIR/tmp" && quarantine=$(mktemp -d "$STATE_DIR/tmp/skill.XXXXXX") || return 1
  home=$quarantine/home work=$quarantine/work
  mkdir "$home" "$work" "$quarantine/skill" || return 1
  if [[ -n $ref ]]; then skill_from_git; else skill_from_cli; fi || {
    # The reason without the CLI's progress drawing: printable text only.
    skill_error "can't fetch $id from $source: $(tail -c 2000 "$home/log" | LC_ALL=C tr -cd '[:print:]\n' |
      sed 's/\[[0-9;?]*[A-Za-z]//g' | grep '[[:alpha:]]' | tail -n 3 | paste -sd ' ' | cut -c1-500)"
    rm -rf "$quarantine"
    return 1
  }
  if [[ ! $commit =~ ^[0-9a-f]{40}$ ]]; then
    skill_error "can't fetch $id from $source: it doesn't say which commit it is"
  elif skill_acceptable "$found" && chmod -R ug-s,u+rwX "$found" && mv "$found" "$quarantine/skill/$id"; then
    rm -rf "$home" "$work"
    printf '%s\t%s\n' "$quarantine/skill/$id" "$commit"
    return 0
  fi
  rm -rf "$quarantine"
  return 1
}

# Removes the quarantine a skill_fetch directory is in.
skill_discard() {
  [[ $1 == "$STATE_DIR"/tmp/skill.??????/skill/* ]] && rm -rf "${1%/skill/*}"
}

# What a skill says it is, as JSON: its name and description, the text of its SKILL.md and its files.
skill_meta() {
  local dir=$1
  [[ -f $dir/SKILL.md && ! -L $dir/SKILL.md ]] || return 1
  jq -n --arg id "$(basename "$dir")" --rawfile name <(skill_field "$dir/SKILL.md" name) \
    --rawfile description <(skill_field "$dir/SKILL.md" description) \
    --rawfile text <(head -c 102400 "$dir/SKILL.md") \
    --rawfile files <(cd "$dir" && find . -type f -printf '%m %s %P\0' | LC_ALL=C sort -z -k 3) '{
      name: (if $name == "" then $id else $name[:200] end),
      description: $description[:1000],
      # The cut can fall inside a character.
      skillMd: ($text | sub("\ufffd+$"; "")),
      files: [$files | split("\u0000")[] | select(. != "") | capture("^(?<mode>\\d+) (?<size>\\d+) (?<path>.*)$"; "s") |
        {path, size: (.size | tonumber), executable: (.mode | test("[1357]"))}]
    }'
}

# One sha256 for a skill's content: of every file's path and sha256, in the order of the paths.
skill_hash() (
  set -o pipefail
  cd "$1" 2>/dev/null && [[ -n $(find . -type f -print -quit) ]] || exit 1
  find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum -z -- | sha256sum | cut -d ' ' -f 1
)

# Whether SkillSpector is installed, in the version above or a newer one.
skill_scanner_ready() {
  local version
  version=$(timeout 60 skillspector --version 2>/dev/null </dev/null | grep -oE '[0-9]+(\.[0-9]+)+' | head -n 1)
  [[ -n $version && $(printf '%s\n' "$SKILLSPECTOR_VERSION" "$version" | sort -V | head -n 1) == "$SKILLSPECTOR_VERSION" ]]
}

# Scans a skill with SkillSpector's rules and skill-rules/ (no model), and prints what the board keeps of it:
# {verdict, score, severity, scanner, llm, complete, scannedAt, findings}. Follows "Recommended gate mapping" in
# SkillSpector's README, but for the verdict and `complete`, which the board decides on: anything that isn't a report of
# the scan asked for is a failed scan. That fails with nothing printed, and such a skill must not be used.
# Never pass --use-shipped-baseline: a skill could then silence its own findings.
skill_scan() {
  local dir=$1 work status scan
  if [[ ! -f $dir/SKILL.md ]]; then
    skill_error "can't scan: no SKILL.md"
    return 1
  fi
  # SkillSpector scans without a word when the directory has no rules in it.
  if [[ -z $(find "$SKILL_RULES" -name '*.yar' -type f -print -quit 2>/dev/null) ]]; then
    skill_error "can't scan: no rules in $SKILL_RULES"
    return 1
  fi
  mkdir -p "$STATE_DIR/tmp" && work=$(mktemp -d "$STATE_DIR/tmp/skill-scan.XXXXXX") || return 1
  skill_run "$SKILL_SCAN_TIMEOUT" "$work" skillspector scan --no-llm --format json --output "$work/report.json" \
    --yara-rules-dir "$SKILL_RULES" -- "$dir" >"$work/log" 2>&1
  status=$?
  # 1 is a finished scan too, of a skill it advises against.
  if ((status > 1)); then
    skill_error "the scan failed (exit status $status): $(LC_ALL=C tr -cd '[:print:]\n' <"$work/log" | tail -n 3 |
      paste -sd ' ' | cut -c1-500)"
  elif ! scan=$(jq -ce --argjson status "$status" '
    def text($max): if . == null then "" else tostring[:$max] end;
    def rank: {"CRITICAL": 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}[.severity // ""] // 4;
    .risk_assessment as $risk | .analysis_completeness.is_complete as $complete |
    select(.execution_successful == true and .metadata.llm_requested == false) |
    select($risk.recommendation | IN("SAFE", "CAUTION", "DO_NOT_INSTALL")) |
    select(($risk.score | type) == "number" and $risk.score >= 0 and $risk.score <= 100) |
    select(($complete | type) == "boolean" and (.issues | type) == "array") |
    select((.metadata.skillspector_version | type) == "string") |
    # A complete SAFE scan ends with 0.
    select($status == 0 or $risk.recommendation != "SAFE" or ($complete | not)) |
    {
      verdict: $risk.recommendation,
      score: $risk.score,
      severity: ($risk.severity | text(50)),
      scanner: "skillspector \(.metadata.skillspector_version)"[:100],
      llm: false,
      complete: $complete,
      scannedAt: (now | todate),
      findings: [.issues | sort_by(rank)[:50][] | {
        id: (.id | text(200)),
        category: (.category | text(200)),
        pattern: (.pattern | text(1000)),
        severity: (.severity | text(50)),
        file: (.location.file | if . == null then null else text(1000) end),
        line: (.location.start_line | if type == "number" and . >= 0 then floor else null end),
        finding: (.finding | text(300))
      }]
    }' "$work/report.json" 2>/dev/null); then
    skill_error "the scan failed: no usable report"
  else
    rm -rf "$work"
    printf '%s\n' "$scan"
    return 0
  fi
  rm -rf "$work"
  return 1
}
