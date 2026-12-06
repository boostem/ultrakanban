---
name: ultrakanban
description: Work tickets from an ultrakanban board - claim a ticket, read its comments, post a plan, report progress, attach screenshots, open a pull request, submit it for review, and act on review feedback. Use when asked to work from the kanban board, pick up or take tickets, check the board, or when a board or ticket link is mentioned.
---

# Working from an ultrakanban board

The board is an HTTP API. Full reference: `GET $KANBAN/api` (markdown, about 120 KB: list its headings
with `curl -s $KANBAN/api | grep -n '^#'` and print only the section you need with `sed -n`). Every write is atomic, so several
agents can work the same board safely.

## Setup

- `KANBAN` — the board's base URL, e.g. `http://localhost:4317`. Ask the user if you don't have it.
- `BOARD` — the board id. List boards with `curl -s $KANBAN/api/boards`; ask the user which one if several.
- Read the board's description once (`curl -s "$KANBAN/api/boards/$BOARD?compact=1" | jq -r .board.description`): it is where
  people put what the board is for and the conventions every ticket on it should follow. Follow them unless a ticket
  says otherwise. The board's agent loop puts it in your prompt, so there you needn't fetch it.
- Send `-H "X-Actor: <your name>"` on every write so the activity log shows who did what. Use the same name
  as the `agent` field.
- Your name is `<agent>/<model>/<effort>`: the agent, then your exact model and effort level, e.g.
  `claude/claude-opus-5-5/high`. When you are given a name (the board's agent loop always gives one), use exactly
  that. Otherwise build it this way, with `claude` as the agent for Claude Code, and never make one up: the board
  and its dashboard group work by name, so the same model and effort must always show up under the same name.

## Working rules

- **One ticket at a time, one agent at a time.** Claim a ticket, finish it, then claim the next. Never
  claim a second ticket while one is in progress, and don't run several board agents in parallel in one
  checkout: they produce conflicting branches and review noise. To work several tickets at once, set the
  board's **Parallel runs** instead: the board's agent then runs each ticket in its own git worktree.
- **A fresh agent per ticket.** When you are orchestrating, spawn a new subagent for each ticket and give it
  only the ticket id and this skill. Let it finish and report back before spawning the next one. This keeps
  each agent's context small — never carry one agent through several tickets.
- **Don't loop for days in one session** (no `/loop` or long-lived orchestrator): to work a board unattended, switch on
  the board's agent (Board settings), which starts a short-lived `claude -p` per ticket and per round of feedback.
- **Read before you write.** Ticket comments and pull request review comments are how humans steer you.
- **Read again before you finish.** People often comment while you work. Just before you submit a ticket for review
  or post your closing comment, read its activity again (and, if it has one, the pull request's comments) and handle
  whatever came in since you last looked, so your summary doesn't skip it.
- **Never move a ticket to the done column.** It moves there by itself when the pull request is merged.
- **People move tickets too, and their moves count.** If someone moves your ticket back to Todo or before it, to
  Cancelled, or unassigns or reassigns it, it is no longer yours: stop, don't claim, move or submit it, and say in a
  ticket comment what you had done (e.g. the branch you pushed). If someone moves it from review back to In progress, they want more work on it: find out what from their
  comments, or ask in a ticket comment. Moving it into review yourself is still how you submit it. Re-read the
  ticket (`GET /api/tickets/$TICKET`) before you submit it for review, to be sure it is still yours.
- **Mark a ticket blocked before you hand it back for being blocked.** If it waits for something else, don't just
  release it (`claim-next` would hand it straight back): first mark it so `claim-next` skips it. Append `Blocked by #12` to its
  description when it waits for another ticket (it becomes claimable again by itself once #12 is done), or tag it
  `blocked` when it waits for something off the board (a person has to remove the tag). Update it with
  `PATCH /api/tickets/$TICKET` and `ifVersion`, keeping its other tags. Then say why in a ticket comment and release
  it (`POST /api/tickets/$TICKET/release` with `{"agent":"<you>","moveTo":"<the column it came from>"}`).
- **Keep your context small.** Everything a command prints is sent again with every later step. Search first (`grep -n`) and read the lines you
  need (`sed -n 120,180p`) instead of printing whole large files; ask the board for lean JSON (`?compact=1` lists
  tickets without their descriptions, `?column=` and `?assignee=` filter `/boards/$BOARD/tickets`, `?afterId=` and
  `?type=comment` trim a ticket's activity) and trim the rest with `jq`; print only the failures and summary of long
  test or build output; look at each screenshot once, cropped to what changed.

## 1. Claim a ticket

```sh
curl -s -X POST $KANBAN/api/boards/$BOARD/tickets/claim-next \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d "{\"agent\":\"$ME\",\"column\":\"Todo\",\"moveTo\":\"In progress\"}"
```

Only one agent wins a ticket. `404 no_ticket_available`: nothing to do, stop and report that.
It skips blocked tickets: tagged `blocked`, waiting for an unfinished ticket (`blocked by #12`, `depends on #12`), or
with unfinished sub-tickets.
`429 usage_reserve_reached` means the rest of the week's or the session's Claude usage is kept for people: don't claim
anything else (not even a specific ticket); stop and report the message.
To work a specific ticket instead, use `POST /api/tickets/$TICKET/claim` with the same body minus `column`.

## 2. Read the ticket and its comments

```sh
curl -s $KANBAN/api/tickets/$TICKET            # title, description (markdown), tags, due date, pull request
curl -s "$KANBAN/api/tickets/$TICKET/activity?type=comment"   # its comments, oldest first
```

Leave out `?type=comment` for its whole history. Note the `id` of the
newest entry you read: `?afterId=<id>` later lists only what came after it.

Follow any checklist (`- [ ] step`) in the description (see section 4). Comments often contain corrections that are newer than the
description — treat the newest instruction as the one that counts. If they conflict with the description or
are unclear, ask in a comment and stop rather than guessing.

## 3. Post your plan and size estimate

Once you have read the ticket and the code it touches, and before you start, post a short markdown plan with the
ticket's size: `S` small and contained, `M` across a few files, `L` large, across several areas or with open questions.

```sh
curl -s -X POST $KANBAN/api/tickets/$TICKET/plan \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d "{\"agent\":\"$ME\",\"estimate\":\"M\",\"plan\":\"<markdown>\"}"
```

If the board holds tickets of that size for approval, the response has `"approval": "pending"`: stop, don't work the
ticket, and exit. A person approving it (`"approval": "approved"`) is your go-ahead. A comment on it meanwhile may ask for a different plan: answer it, post the revised plan, and wait
again. Never approve your own plan. Post one plan when you start a ticket, not with every run on it; post it again only
when the plan changes a lot.

When the board holds no tickets for approval (`approvalSize` null in `GET /api/boards/$BOARD`), a one-line plan is
enough for a small ticket, or skip it.

## 4. Work, and report as you go

If the description has a checklist, check off each step on the board as soon as you finish it (0-based, in the order
they appear) instead of editing the description. Do it then, not all at once before you submit: people follow the
ticket's progress by it. Check off only what you did. Leave a step you skipped or that turned out not to apply unchecked and say why in your
review comment: a person decides, and the board's auto-merge waits until every step is checked.

```sh
curl -s $KANBAN/api/tickets/$TICKET/checklist     # [{ "index": 0, "text": "...", "checked": false }, ...]
curl -s -X POST $KANBAN/api/tickets/$TICKET/checklist/0 \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" -d '{"checked":true}'
```

Comment when you start something long, make a notable decision, or get blocked:

```sh
curl -s -X POST $KANBAN/api/tickets/$TICKET/comments \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" -d '{"body":"<markdown>"}'
```

## 5. Attach screenshots of visible changes

If the change is visible (UI, styling, charts, CLI output), attach screenshots or a short recording. PNG, JPEG, GIF,
WebP, MP4 and WebM are shown inline, other files are downloads. Up to 25 MB each:

```sh
curl -s -X POST $KANBAN/api/tickets/$TICKET/attachments -H "X-Actor: $ME" -F file=@screenshot.png
```

## 6. Open a pull request and submit for review

Push a branch, open the pull request, then submit the ticket with it. First read the activity again (see Working
rules) and check the checklist (`GET /api/tickets/$TICKET/checklist`, see section 4).

```sh
curl -s -X POST $KANBAN/api/tickets/$TICKET/review \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d "{\"agent\":\"$ME\",\"pullRequest\":\"$PR_URL\",\"comment\":\"What changed and how it was verified. Screenshots attached.\"}"
```

This links the pull request, keeps the ticket yours and moves it to the review column in one step. On a board with a
local repository, the pull request is a local one on the board instead (see [Local pull requests](#local-pull-requests)).

**Questions need no pull request.** A ticket tagged `question` asks for an answer, not a change: investigate, then
submit it with the answer as the comment and no `pullRequest` (`{"agent":"<you>","comment":"<the answer>"}`). A
person reads it and closes the ticket. Open a pull request only if the ticket also asks for a change.

**A parent whose sub-tickets are all finished needs no pull request either** when nothing is left to do: check the
sub-tickets did what it asked, then submit it with a summary as the comment and no `pullRequest`.

## 7. Answer review feedback

After submitting, check both places for feedback until the pull request is merged or you are told to stop.

```sh
curl -s "$KANBAN/api/tickets/$TICKET/activity?afterId=$LAST_ID&type=comment"   # new ticket comments
gh pr view $PR_URL --comments                  # pull request conversation
gh api repos/$OWNER/$REPO/pulls/$NUMBER/comments   # inline review comments on the diff
gh pr checks $PR_URL                           # failing CI is feedback too
```

Address every point: push fixes, re-attach screenshots if the UI changed, reply on the pull request, and
summarise in a ticket comment. Resolve merge conflicts by rebasing the pull request's branch onto
the base branch (`git fetch origin && git rebase origin/<base>`), not by merging it in. Keep both sides' changes in
each conflict, never dropping what the base branch added; afterwards `git diff origin/<base>...HEAD` should show only the pull
request's own changes. Then push with `git push --force-with-lease` (never a plain `--force`). Then wait for the merge — the ticket moves to the done column on its own. If the pull
request is closed without merging, comment on the ticket saying why and release it into the board's Cancelled
column: `POST /api/tickets/$TICKET/release` with `{"agent":"<you>","moveTo":"Cancelled"}` (if the board has no
such column, ask in a comment instead).

End every pull request comment, review and inline reply you post with this line, using your agent name:

```
<!-- ultrakanban:<your name> -->
```

It is invisible on GitHub, and is how `scripts/agent-loop.sh` tells your replies apart from reviewers' feedback.

Failing CI isn't always about the code. Before fixing a failing check, read the failing job's log
(`gh run view <run id> --log-failed`). If it doesn't come from the code (billing limits, lost runners,
infrastructure, an unrelated flaky test, missing secrets), push nothing, not even an empty commit: explain it in a
ticket comment and stop. A human has to fix CI.

## Local pull requests

A board with a local repository (its `localRepoPath`, a git repository on the machine; the loop's prompt says so) has
nothing on GitHub: don't use `gh` for it. That repository is your checkout's `origin`. Push a branch of your own to it
(a branch checked out there can't be pushed to), then open the pull request on the board, which links it to the ticket:

```sh
git push -u origin $BRANCH
curl -s -X POST $KANBAN/api/tickets/$TICKET/local-pull-request \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d "{\"head\":\"$BRANCH\",\"title\":\"...\",\"body\":\"markdown\"}"   # base: the default branch unless given
```

Its `url` is `/b/$BOARD/pr/<number>`: submit the ticket for review with it as the `pullRequest`, as above. A person
reviews and merges it on the board (closing it cancels the ticket). There is no CI. Feedback is in its comments; inline ones have a `path`, `line` and `side` (`right` for
the head's version of the file, `left` for the base's):

```sh
curl -s $KANBAN/api/boards/$BOARD/pull-requests/$NUMBER | jq '{state, head, base, comments}'
curl -s $KANBAN/api/boards/$BOARD/pull-requests/$NUMBER/diff     # the diff, file by file
curl -s -X POST $KANBAN/api/boards/$BOARD/pull-requests/$NUMBER/comments \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d '{"body":"Done.\n\n<!-- ultrakanban:<your name> -->","path":"src/a.ts","line":12,"side":"right"}'
```

Reply to a comment on the whole pull request without `path`, `line` and `side`, and to an inline one with the ones it
has. End every reply with the marker line, as on GitHub. Push fixes to the pull request's branch on `origin`; it follows
the branch, so it needs nothing else. Merge conflicts make merging it fail: rebase yours onto the base branch, as for
a GitHub pull request, and push with `git push --force-with-lease`.

## Handling errors

| Response                      | Meaning                                                                    |
| ----------------------------- | -------------------------------------------------------------------------- |
| `409 already_claimed`         | Another agent got there first. Claim a different ticket.                   |
| `409 blocked`                 | A direct claim of a ticket `claim-next` would skip. Claim another ticket.  |
| `409 claimed_by_other`        | The ticket isn't yours; don't touch it.                                    |
| `409 version_conflict`        | Someone edited it meanwhile. Re-read the ticket and redo your edit.        |
| `409 pull_request_not_merged` | You tried to move a ticket into the done column. Don't; the merge does it. |
| `409 awaiting_approval`       | The ticket's plan waits for approval. Stop, and don't work it until then.  |
| `409 pull_request_exists`     | The branch or ticket has an open local pull request: push to its branch.   |
| `404 no_ticket_available`     | Nothing to claim right now.                                                |
| `429 usage_reserve_reached`   | Claude usage is kept for people. Stop and report it.                       |

## Creating tickets

When asked to file work rather than do it:

```sh
curl -s -X POST $KANBAN/api/boards/$BOARD/tickets \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d '{"title":"...","description":"markdown, use - [ ] for steps","column":"Todo","priority":"high","tags":["bug"],"agentModel":"sonnet","agentEffort":"medium"}'
```

Pick `agentModel` and `agentEffort` for each ticket: the board's agent works it with them, so pick the cheapest that
can do it well. Omit both (the board's defaults) when unsure, or when asked to. On a
board that routes with Jev (`jevEnabled`, `jevMode` `on`), leave them out: the claim picks the model and effort from
the ticket, and a setting you name overrides that.

- Model aliases: `fable`, `opus`, `sonnet`, `haiku`.
- `haiku` at `low`: mechanical edits where the change is fully spelled out (a rename, bumping a version, a typo).
- `sonnet` at `medium`: routine, well-scoped work: copy and docs, small UI changes, a clear bug with a known cause.
- `opus` at `medium`: changes across several files or areas that need judgment.
- `opus` at `high` (`xhigh` rarely): hard bugs with unknown causes, design or architecture, concurrency, security.

The board can suggest a setting from how similar tickets went: `GET $KANBAN/api/boards/$BOARD/agent-suggestion?title=...&tag=bug`
returns the cheapest model and effort that finished tickets like it (`suggestion`, null when there is no history yet).

### Grouping tickets in an epic

Group several tickets that together make up one larger feature in an epic. Look for a fitting one first (`GET $KANBAN/api/boards/$BOARD/epics`), otherwise
create it with a short description of the feature:

```sh
curl -s -X POST $KANBAN/api/boards/$BOARD/epics \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d '{"title":"Dark mode","description":"markdown: what the feature is and why"}'
```

Then pass `"epic":"Dark mode"` (its title or id) on each ticket you file for it. An epic isn't work to claim: it is
done by itself once all its tickets are. Don't make an epic for a single ticket, or for tickets that are unrelated.

## Splitting a ticket into sub-tickets

When a ticket is too big for one pull request, or you are asked to break it up, split it instead of working it:
create one sub-ticket per piece, each small enough for one pull request and with its own description and checklist.

```sh
curl -s -X POST $KANBAN/api/tickets/$TICKET/children \
  -H 'Content-Type: application/json' -H "X-Actor: $ME" \
  -d '{"title":"...","description":"...","column":"Todo","agentModel":"sonnet","agentEffort":"medium"}'
```

`claim-next` skips the parent until they are all finished, then hands it out again for whatever is left. So once
they exist, comment on the parent
with what you split it into and release it back to its column (`POST /api/tickets/$TICKET/release` with
`{"agent":"<you>","moveTo":"Todo"}`). `GET /api/tickets/$TICKET/children` lists them. Sub-tickets waiting on one
another say so in their descriptions (`Blocked by #12`).
