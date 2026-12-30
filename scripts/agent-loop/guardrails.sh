# shellcheck shell=bash
# The hardware limits for agent runs ("guardrails", see GET /api/system/guardrails): what this machine has, whether it
# can hold the runs to limits, the combined limits of all runs and what they use. Sourced by agent-supervisor.sh, which
# reports the machine to the board and applies what the board says, and by agent-loop.sh.
#
# What depends on the platform is behind guardrails_supported, guardrails_host, guardrails_apply, guardrails_in_effect
# and guardrails_usage. Only Linux with systemd user services is implemented, where the limits are those of the slice
# all loops and runs are in. Anywhere else guardrails_supported fails, and nothing but guardrails_host may be called.

GUARDRAILS_SLICE=${GUARDRAILS_SLICE:-app-ultrakanban.slice}
GUARDRAILS_CGROUPS=${GUARDRAILS_CGROUPS:-/sys/fs/cgroup}
# The board's limits, as a drop-in of the slice, so that they hold from the start after a reboot, before the supervisor
# is up. systemd merges the drop-ins of all its directories sorted by file name and the last one wins: this one comes
# after what `systemctl --user set-property` (50-MemoryMax.conf) and `edit` (override.conf) write.
GUARDRAILS_DROP_IN=${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user/$GUARDRAILS_SLICE.d/zz-ultrakanban-guardrails.conf
# Where `set-property --runtime` writes, and the checksums of the files guardrails_apply had it write there.
GUARDRAILS_RUNTIME=${XDG_RUNTIME_DIR:-/run/user/$UID}
GUARDRAILS_RUNTIME_DIR=$GUARDRAILS_RUNTIME/systemd/user.control/$GUARDRAILS_SLICE.d
GUARDRAILS_RUNTIME_LIST=$GUARDRAILS_RUNTIME/ultrakanban-guardrails-$GUARDRAILS_SLICE

# The slice's properties for the board's effective limits: with the limit each one is (as guardrails_limits prints it),
# the controller it needs, and how far the kernel's value may be off (it rounds sizes down to whole pages).
# MemoryHigh, where the kernel starts to slow the runs down and take memory back, is 90% of MemoryMax.
# shellcheck disable=SC2016 # jq's variables
GUARDRAILS_JQ='
  def properties:
    (.memoryMaxBytes * 0.9 | floor) as $high | ([.cpuCores * 100 | round, 1] | max) as $percent |
    [{name: "MemoryMax", value: "\(.memoryMaxBytes)", limit: "memoryMaxBytes", wanted: .memoryMaxBytes, needs: "memory", off: 65536},
     {name: "MemoryHigh", value: "\($high)", limit: "memoryHighBytes", wanted: $high, needs: "memory", off: 65536},
     {name: "MemorySwapMax", value: "\(.swapMaxBytes)", limit: "swapMaxBytes", wanted: .swapMaxBytes, needs: "swap", off: 65536},
     {name: "CPUQuota", value: "\($percent)%", limit: "cpuCores", wanted: ($percent / 100), needs: "cpu", off: 0.01},
     {name: "TasksMax", value: "\(.tasksMax)", limit: "tasksMax", wanted: .tasksMax, needs: "pids", off: 1}];'

# linux, darwin or windows (Git Bash and the like).
guardrails_platform() {
  case $(uname -s) in
    Darwin) echo darwin ;;
    MINGW* | MSYS* | CYGWIN*) echo windows ;;
    *) echo linux ;;
  esac
}

# What the runs live in here, which is what could limit them: systemd, container or none.
guardrails_kind() {
  if [[ -n ${ULTRAKANBAN_AGENTS_CONTAINER:-} ]]; then
    echo container
  elif [[ $(guardrails_platform) == linux && -z ${NO_SYSTEMD:-} ]] &&
    systemctl --user show-environment >/dev/null 2>&1; then
    echo systemd
  else
    echo none
  fi
}

# Prints the directory of a user unit's cgroup, or of the user manager's own without a unit. Nothing when it has none
# now: a slice has one only while something runs in it.
guardrails_cgroup() {
  local group
  group=$(systemctl --user show ${1:+"$1"} -p ControlGroup --value 2>/dev/null)
  [[ -n $group && -d $GUARDRAILS_CGROUPS$group ]] && printf '%s\n' "$GUARDRAILS_CGROUPS$group"
}

# Prints the cgroup controllers user services can use here, and "swap" when the kernel counts swap by cgroup. Those of
# the user manager, not of the slice's parent, which only has the ones some unit in it uses so far.
guardrails_controllers() {
  local cgroup controllers=
  cgroup=$(guardrails_cgroup) || return 0
  { read -r controllers; } 2>/dev/null <"$cgroup/cgroup.controllers"
  [[ -e $cgroup/memory.swap.max ]] && controllers+=' swap'
  printf '%s\n' "$controllers"
}

# Whether this machine can hold all runs together to limits: with the memory and pids controllers at least (what else is
# missing, guardrails_enforcement says). Sets guardrails_reason to why not.
guardrails_supported() {
  local controllers controller missing=()
  guardrails_reason=
  case $(guardrails_platform)/$(guardrails_kind) in
    darwin/*) guardrails_reason='Currently not supported on macOS' ;;
    windows/*) guardrails_reason='Currently not supported on Windows' ;;
    */container) guardrails_reason='Currently not supported in the agents container' ;;
    */none) guardrails_reason='Currently not supported without systemd user services' ;;
  esac
  [[ -z $guardrails_reason ]] || return 1
  controllers=$(guardrails_controllers)
  for controller in memory pids; do
    [[ " $controllers " == *" $controller "* ]] || missing+=("$controller")
  done
  ((${#missing[@]})) || return 0
  if ((${#missing[@]} == 1)); then
    guardrails_reason="The ${missing[0]} controller isn't delegated to user services"
  else
    guardrails_reason="The memory and pids controllers aren't delegated to user services"
  fi
  return 1
}

# Prints, by limit, whether the slice holds the runs to it, as the board's `enforcement`. Only of the combined limits.
guardrails_enforcement() {
  jq -nc --arg controllers "$(guardrails_controllers)" '
    ($controllers | split(" ")) as $has
    | def needs($name): if ($has | index([$name])) then {level: "enforced", reason: null}
        else {level: "none", reason: "the \($name) controller isn'\''t delegated to user services"} end;
      {memoryMaxBytes: needs("memory"), cpuCores: needs("cpu"), tasksMax: needs("pids"),
       swapMaxBytes: (if ($has | index(["swap"])) then needs("memory")
         elif ($has | index(["memory"])) then {level: "none", reason: "the kernel doesn'\''t count swap by cgroup"}
         else needs("memory") end)}'
}

# Prints the total memory and swap in bytes from the text of /proc/meminfo on stdin.
guardrails_meminfo() {
  awk '$1 == "MemTotal:" { memory = $2 } $1 == "SwapTotal:" { swap = $2 }
    END { printf "%.0f %.0f\n", memory * 1024, swap * 1024 }'
}

# Prints the size and free space in bytes from the output of `df -Pk <folder>` on stdin.
guardrails_df() { awk 'NR > 1 { size = $2; free = $4 } END { printf "%.0f %.0f\n", size * 1024, free * 1024 }'; }

# Prints this machine as the board's `host`: `guardrails_host <folder on the agents' disk>`.
guardrails_host() {
  local dir=$1 memory swap cores size free
  if [[ -r /proc/meminfo ]]; then
    read -r memory swap < <(guardrails_meminfo </proc/meminfo)
  else
    memory=$(sysctl -n hw.memsize 2>/dev/null)
    # "total = 2048.00M  used = ..."
    swap=$(sysctl -n vm.swapusage 2>/dev/null | LC_ALL=C awk '{ printf "%.0f\n", $3 * 1024 * 1024 }')
  fi
  cores=$(nproc 2>/dev/null || sysctl -n hw.ncpu 2>/dev/null)
  # The folder may not be there yet.
  while [[ ! -d $dir && $dir == */* ]]; do dir=${dir%/*}; done
  read -r size free < <(LC_ALL=C df -Pk "${dir:-/}" 2>/dev/null | guardrails_df)
  jq -nc --arg platform "$(guardrails_platform)" --arg kind "$(guardrails_kind)" --argjson memory "${memory:-0}" \
    --argjson swap "${swap:-0}" --argjson cores "${cores:-1}" --argjson size "${size:-0}" --argjson free "${free:-0}" \
    '{platform: $platform, kind: $kind, memoryBytes: $memory, swapBytes: $swap, cpuCores: $cores, diskBytes: $size,
      diskFreeBytes: $free}'
}

# Prints the limits a slice really has now, whoever set them, null for none: those of its cgroup, and while it has none,
# those systemd will give it.
guardrails_limits() {
  local shown cgroup file
  shown=$(systemctl --user show "$1" -p MemoryMax -p MemoryHigh -p MemorySwapMax -p CPUQuotaPerSecUSec -p TasksMax \
    2>/dev/null) || return 1
  cgroup=$(guardrails_cgroup "$1")
  {
    printf '%s\n' "$shown"
    if [[ -n $cgroup ]]; then
      echo live=1
      for file in memory.max memory.high memory.swap.max cpu.max pids.max; do
        [[ -r $cgroup/$file ]] && printf '%s=%s\n' "$file" "$(<"$cgroup/$file")"
      done
    fi
  } | jq -Rnc '
    def amount: if . == null or . == "" or . == "infinity" or . == "max" or . == "[not set]" then null else tonumber end;
    # systemd writes the CPU time per second as a time span: 1.500000s, 500ms, 1min 20s.
    def cores: if . == null or . == "" or . == "infinity" then null else
      [scan("([0-9.]+)(h|min|ms|us|s)") | (.[0] | tonumber) * {h: 3600, min: 60, s: 1, ms: 0.001, us: 0.000001}[.[1]]]
      | add end;
    def quota: if . == null or startswith("max") then null else split(" ") | (.[0] | tonumber) / (.[1] | tonumber) end;
    (reduce inputs as $line ({}; ($line | index("=")) as $at
      | if $at then .[$line[:$at]] = $line[$at + 1:] else . end)) as $is
    # The size systemd set rather than the one the kernel rounded down from it.
    | def size($set; $file): ($is[$file] | amount) as $live
        | if $is.live == null then $set
          elif $live != null and $set != null and ($live - $set | fabs) < 65536 then $set else $live end;
      {memoryMaxBytes: size($is.MemoryMax | amount; "memory.max"),
       memoryHighBytes: size($is.MemoryHigh | amount; "memory.high"),
       swapMaxBytes: size($is.MemorySwapMax | amount; "memory.swap.max"),
       cpuCores: (if $is.live == null then $is.CPUQuotaPerSecUSec | cores else $is["cpu.max"] | quota end),
       tasksMax: (if $is.live == null then $is.TasksMax else $is["pids.max"] end | amount)}'
}

# Prints the text of the drop-in for the board's effective limits (JSON).
guardrails_drop_in() {
  jq -er "$GUARDRAILS_JQ"'
    "# The limits for all agent runs together, as set on the ultrakanban board (/api/system/guardrails). Written by its\n"
    + "# agent supervisor, which overwrites changes made here: change them on the board.\n[Slice]\n"
    + (properties | map("\(.name)=\(.value)\n") | add)' <<<"$1"
}

# Prints the properties (as set-property takes them) in which the limits in force differ from the board's effective
# ones, of those this machine can enforce: `guardrails_differing <effective> <in force> <controllers>`.
guardrails_differing() {
  jq -r --argjson now "$2" --arg controllers "$3" "$GUARDRAILS_JQ"'
    ($controllers | split(" ")) as $has | properties[] | .needs as $needs | select($has | index([$needs]))
    | select($now[.limit] == null or ($now[.limit] - .wanted | fabs) >= .off) | "\(.name)=\(.value)"' <<<"$1"
}

# As guardrails_differing, reading what is in force until nothing differs, for 2 seconds at most: systemd can still be
# at it, and the kernel takes memory back before a lower limit is set.
guardrails_unmet() {
  local try now differing=
  for try in {1..10}; do
    ((try == 1)) || sleep 0.2
    now=$(guardrails_limits "$GUARDRAILS_SLICE") || return 0
    differing=$(guardrails_differing "$1" "$now" "$2")
    [[ -n $differing ]] || return 0
  done
  printf '%s\n' "$differing"
}

# Whether guardrails_apply had this file written (by set-property), and nobody changed it since.
guardrails_wrote() {
  [[ $1 == "$GUARDRAILS_RUNTIME_DIR"/* && -f $1 ]] &&
    grep -qxF -- "$(sha256sum "$1")" "$GUARDRAILS_RUNTIME_LIST" 2>/dev/null
}

# Prints what changed from one guardrails_limits to another, for the log; nothing when nothing did.
guardrails_change() {
  jq -nr --argjson old "$1" --argjson new "$2" '
    def size: if . == null then "no limit" else "\(. / 1073741824 * 100 | round / 100) GiB" end;
    def count: if . == null then "no limit" else "\(.)" end;
    def change($name; $limit; show): if $old[$limit] == $new[$limit] then empty
      else "\($name) \($old[$limit] | show) -> \($new[$limit] | show)" end;
    [change("memory"; "memoryMaxBytes"; size), change("memory before slowing down"; "memoryHighBytes"; size),
     change("swap"; "swapMaxBytes"; size), change("cores"; "cpuCores"; count), change("processes"; "tasksMax"; count)]
    | join(", ")'
}

# Makes the board's effective limits (JSON) the ones in force on the slice, without restarting anything in it. The
# drop-in is written only when it changes. If something else still wins (a drop-in sorted after it, a set-property since),
# the properties that differ are set at runtime too. The person's own drop-ins stay as they are.
guardrails_apply() {
  local effective=$1 text before after changes differing properties controllers property path tmp reload=
  text=$(guardrails_drop_in "$effective") || { echo "can't read the board's limits for the agents: $effective"; return 1; }
  before=$(guardrails_limits "$GUARDRAILS_SLICE") || { echo "can't read the limits of $GUARDRAILS_SLICE"; return 1; }
  controllers=$(guardrails_controllers)
  if [[ $text != "$(cat "$GUARDRAILS_DROP_IN" 2>/dev/null)" ]]; then
    # Replaced with a rename, so systemd never reads half of it.
    if ! { mkdir -p "${GUARDRAILS_DROP_IN%/*}" && tmp=$(mktemp "${GUARDRAILS_DROP_IN%/*}/.guardrails.XXXXXX") &&
      printf '%s\n' "$text" >"$tmp" && chmod 644 "$tmp" && mv -f "$tmp" "$GUARDRAILS_DROP_IN"; }; then
      echo "can't write $GUARDRAILS_DROP_IN"
      [[ -z ${tmp:-} ]] || rm -f "$tmp"
      return 1
    fi
    # The old limits set at runtime, if they were.
    for path in "$GUARDRAILS_RUNTIME_DIR"/*.conf; do
      if guardrails_wrote "$path"; then rm -f "$path"; fi
    done
    rm -f "$GUARDRAILS_RUNTIME_LIST"
    reload=1
  elif [[ $(systemctl --user show "$GUARDRAILS_SLICE" -p NeedDaemonReload --value 2>/dev/null) == yes ]]; then
    reload=1
  fi
  [[ -z $reload ]] || systemctl --user daemon-reload

  differing=$(guardrails_unmet "$effective" "$controllers")
  if [[ -n $differing ]]; then
    mapfile -t properties <<<"$differing"
    echo "something else sets limits of $GUARDRAILS_SLICE; setting the board's at runtime: ${properties[*]}"
    systemctl --user set-property --runtime "$GUARDRAILS_SLICE" "${properties[@]}"
    for property in "${properties[@]}"; do
      path=$GUARDRAILS_RUNTIME_DIR/50-${property%%=*}.conf
      [[ -f $path ]] && ! guardrails_wrote "$path" && sha256sum "$path" >>"$GUARDRAILS_RUNTIME_LIST"
    done
    differing=$(guardrails_unmet "$effective" "$controllers")
    [[ -z $differing ]] || echo "$GUARDRAILS_SLICE still doesn't have the board's ${differing//$'\n'/ }"
  fi
  after=$(guardrails_limits "$GUARDRAILS_SLICE") || return 1
  changes=$(guardrails_change "$before" "$after")
  [[ -z $changes ]] || echo "limits for all agent runs together, from the board: $changes"
}

# Prints the slice's other drop-ins that set one of the limits, one per line.
guardrails_overrides() {
  local paths path
  read -ra paths < <(systemctl --user show "$GUARDRAILS_SLICE" -p DropInPaths --value 2>/dev/null)
  for path in ${paths[@]+"${paths[@]}"}; do
    [[ $path -ef $GUARDRAILS_DROP_IN ]] && continue
    grep -qE '^[[:space:]]*(MemoryMax|MemoryHigh|MemorySwapMax|CPUQuota|TasksMax)[[:space:]]*=' "$path" 2>/dev/null ||
      continue
    guardrails_wrote "$path" || printf '%s\n' "$path"
  done
}

# Prints the active slices inside the agents' slice, with their limits and memory, as the board's `unmanaged`. All of
# them are someone else's, as the loop makes none, and are only ever read: never set, reverted or stopped. systemd keeps
# a slice active after the last thing in it ended, so one without processes doesn't count.
guardrails_unmanaged() {
  local unit limits cgroup memory
  while read -r unit _; do
    [[ $unit == "${GUARDRAILS_SLICE%.slice}"-*.slice ]] || continue
    cgroup=$(guardrails_cgroup "$unit") && grep -qx 'populated 1' "$cgroup/cgroup.events" 2>/dev/null || continue
    limits=$(guardrails_limits "$unit") || continue
    memory=0
    { read -r memory; } 2>/dev/null <"$cgroup/memory.current"
    jq -c --arg unit "$unit" --argjson memory "${memory:-0}" '{unit: $unit} + . + {memoryBytes: $memory}' <<<"$limits"
  done < <(systemctl --user list-units --type=slice --state=active --plain --no-legend \
    "${GUARDRAILS_SLICE%.slice}-*.slice" 2>/dev/null) | jq -sc .
}

# Prints the limits in force, the other files that set them and the slices of others, as the board's fields.
guardrails_in_effect() {
  local limits
  limits=$(guardrails_limits "$GUARDRAILS_SLICE") || limits=null
  guardrails_overrides | jq -Rnc --argjson limits "$limits" --argjson unmanaged "$(guardrails_unmanaged)" \
    '{inEffect: $limits, overrides: [inputs], unmanaged: $unmanaged}'
}

# Sets guardrails_used to what all runs use now, as the board's `usage`. Fails when no loop is running. The CPU is the
# average since the last call, so the first one leaves guardrails_used empty; not to be called in a subshell.
guardrails_cpu= guardrails_cpu_at=
guardrails_usage() {
  local cgroup loops scopes memory=0 swap=0 tasks=0 cpu='' at last=$guardrails_cpu last_at=$guardrails_cpu_at
  guardrails_used= guardrails_cpu=
  cgroup=$(guardrails_cgroup "$GUARDRAILS_SLICE") || return 1
  loops=$(compgen -G "$cgroup/ultrakanban-agent@*.service") || return 1
  [[ -n $loops ]] || return 1
  scopes=$(compgen -G "$cgroup/ultrakanban-run-*.scope")
  { read -r memory <"$cgroup/memory.current"; read -r swap <"$cgroup/memory.swap.current"
    read -r tasks <"$cgroup/pids.current"; read -r _ cpu <"$cgroup/cpu.stat"; } 2>/dev/null
  at=${EPOCHREALTIME//[!0-9]/}
  guardrails_cpu=$cpu guardrails_cpu_at=$at
  # The count starts again when the slice does.
  [[ -n $cpu && -n $last ]] && ((cpu >= last && at > last_at)) || return 0
  guardrails_used=$(jq -nc --argjson memory "${memory:-0}" --argjson swap "${swap:-0}" --argjson tasks "${tasks:-0}" \
    --argjson cpu "$((cpu - last))" --argjson time "$((at - last_at))" --arg scopes "$scopes" \
    '{memoryBytes: $memory, swapBytes: $swap, cpuCores: ($cpu / $time * 100 | round / 100), tasks: $tasks,
      runs: ($scopes | split("\n") | map(select(. != "")) | length)}')
}
