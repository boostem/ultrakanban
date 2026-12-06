#!/usr/bin/env bash
# Checks that the worker set for a run on a ticket sets the globals model, effort and worker together, as run_claude
# and the model pauses read them: bash scripts/agent-loop/worker-test.sh
set -u
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
STATE_DIR=$(mktemp -d)
trap 'rm -rf "$STATE_DIR"' EXIT
# shellcheck source=board.sh
source "$here/board.sh"
# shellcheck source=tickets.sh
source "$here/tickets.sh"
log() { :; }

fail=0
check() {
  if [[ $2 == "$3" ]]; then echo "ok   $1"; else echo "FAIL $1: want '$3', got '$2'"; fail=1; fi
}
globals() { echo "$model $effort $worker"; }

# The board's answer to /tickets/<id>/route, with its status on the last line like post's.
route='{"routed": null}'
post() { printf '%s\n200\n' "$route"; }

AGENT=claude MODEL=opus EFFORT=medium
use_worker
check "the loop's own worker" "$(globals)" "opus medium claude/opus/medium"

use_ticket_worker t1 sonnet low
check "the ticket's model and effort" "$(globals)" "sonnet low claude/sonnet/low"

use_fix_worker conflict $'haiku\tlow\t\t'
check "a conflict fix run" "$(globals)" "haiku low claude/haiku/low"
use_ticket_worker t1 - -
check "back to MODEL and EFFORT without a routed answer" "$(globals)" "opus medium claude/opus/medium"

use_fix_worker ci $'\t\tsonnet\thigh'
route='{"routed": {"model": "fable", "effort": "high"}}'
use_ticket_worker t1 - -
check "the board's routed answer" "$(globals)" "fable high claude/fable/high"
exit $fail
