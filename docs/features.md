# Features

- **Boards**: create from templates, switch quickly, rename, export to and import from JSON files
- **Columns**: add, rename, recolor, reorder by drag or menu, delete (optionally moving tickets); a WIP limit set through the API shows as `count / limit`
- **Tickets**: markdown description in a rich editor (headings, lists, checklists, code, links), priority,
  assignee, tags, comments, full activity history, shareable links (`?ticket=<id>`)
- **View**: search, filter by priority/tag/assignee, sort by manual order, priority, recency or title
  (saved per board)
- **Attachments**: screenshots, screen recordings and any other files (archives, logs) on tickets (upload, drag and
  drop or paste); screenshots and recordings are shown in the ticket and its activity, other files are downloads
- **Pull request workflow**: agents submit tickets for review with their GitHub pull request; tickets only enter
  Done once the pull request is merged and move there automatically when it is. Questions (tickets tagged
  `question`) are answered in a comment instead, and you close them yourself by moving them to Done
- **Checks**: a pull request's card shows whether its checks pass, from GitHub Actions or other CI; hover the icon to
  see which fail, and the ticket lists the failing checks with links and an excerpt of why they failed
- **Sub-tickets**: agents split a big ticket into sub-tickets that link back to it; its card shows how many are done,
  and the agent comes back to it only once they all are
- **Epics**: group the tickets of a larger feature, sub-tickets included, in a bar above the columns with each epic's
  progress; click one to see only its tickets (filter by epic), or select several tickets and set their epic in one go. An epic is done once all its tickets are, and agents filing several
  tickets for one feature put them in an epic
- **Per-ticket model and effort**: each ticket can set its own model (`fable`, `opus`, `sonnet`, `haiku` or a full name) and
  effort for the agent, with ticket templates and one "Suggested" chip: the cheapest setting that finished similar
  tickets, or Jev's pick on a board that routes with Jev (chosen by the board's rule, both in its tooltip)
- **Routing with Jev**: optionally, per board, Jev (TypeSafe AI) picks the model and effort for tickets that don't set
  their own when they are claimed, for about $0.0001 a ticket; try it in dry run first and compare on the overview
  ([docs/JEV.md](JEV.md))
- **Plans and approval**: agents post a short plan with a size estimate (S, M or L) when they start a ticket;
  optionally, per board, tickets estimated at a given size or larger wait for you to approve the plan on the ticket
  before the agent spends more tokens on them
- **Run records**: every agent run leaves a record in its ticket's activity: how long it took, its turns and cost, and
  how it ended (finished, failed, timed out, killed, stopped, out of Claude usage), opening to its final message and
  the tool calls it made, so you can see what an agent did and why it's stuck; failed runs stand out
- **Merge all**: merge every pull request in review with one click, one at a time and in an order that avoids
  conflicts (stacked pull requests after the ones they build on); any that conflict after earlier merges are skipped
  for their agent to resolve
- **Fix conflicts**: ask the agents to fix the merge conflicts of the pull requests in review with one click (the
  conflict button on the review column); it comments on each of those tickets and wakes the agent loops up. Extra
  loops that only fix conflicts (Parallel conflict fixes, 2 by default) fix them side by side, even on a board whose
  agent works one ticket at a time
- **Feedback reaches the agent right away**: a comment, an approved plan or a move back into In progress wakes the
  board's agent up, so it answers within seconds instead of after its idle wait
- **Stop and redirect a run**: stop the agent's run from the running ticket's card or the ticket, or post a comment and
  stop the run in one go; the agent keeps its work and context, and carries on where it left off with your new
  instructions
- **Quick merge**: merge a single ticket's pull request from its card in the review column
- **Auto-merge**: optionally, per board, merge pull requests in review by themselves once they have no conflicts,
  every check has passed and every checklist item of their ticket is checked. Cards in review say what each one is
  waiting for ("Waiting for checks", "2 checklist items unchecked", "Waits for #41 to merge first"), and a merge that
  fails shows in red rather than only in the server's log. A ticket can be marked **Don't merge automatically** (in its **Agent options**), to
  leave its pull request for a person to merge
- **Merge method**: one setting per board (Board settings > Pull requests > Merging) for how auto-merge, Merge all and
  the quick merge merge pull requests: merge commit, squash or rebase, or the first one the repository allows
- **Delete branches after merge**: optionally, per board, delete a pull request's branch on GitHub once it is merged,
  moving the pull requests stacked on it to its base first
- **Suggested settings**: entering a board's first GitHub repository in Board settings checks Auto-merge and Delete
  branches after merge, and turning on Run the agent for the first time checks Take tickets from Backlog; the boxes
  show checked before Save and can be unticked. Boards created through the API start with all three off
- **Notifications**: optionally, per board, send an ntfy, Discord or webhook message when a ticket needs you: an agent
  asks a question, CI needs someone, a plan waits for approval, a question is answered or a pull request is ready to merge
- **Usage reserve**: keeps part of the week's Claude plan, of the current session or both for you: agents stop claiming
  new tickets once the week or the session is used that far, shown on the overview's usage bars
- **Costs**: what agent runs cost (estimated) shows on cards, in the ticket, per board and agent on the overview, and
  per completed ticket
- **Archiving**: optionally, per board, hide tickets that have been done for a number of days, so the done column and
  the board agents read stay small; search still finds them and the filter menu can show them
- **Overview**: a dashboard across all boards (`/overview`): which agents are working on what right now, time
  worked, tokens used and tickets completed per agent, activity, work time and token usage per day (by type and by model, e.g. Opus or Haiku), per-board counts
  and a cross-board feed; stale or duplicate agents can be cleared from it
- **Local repository boards**: work a git repository on the machine instead of GitHub, with local pull requests
  reviewed and merged on the board's own pull request page ([docs](agents.md#boards-with-a-local-repository))
- **Setup page logins**: see the agents' GitHub and Claude accounts and log in to either from the Setup page
  ([docs](agents.md#logins-from-the-setup-page))
- **Update button**: the header shows how far the board is behind origin; **Update & restart** pulls, rebuilds and
  restarts it ([docs](running.md#updating))
- **All agents on/off**: a header switch turns every board's agents off and on at once, or stops one board's
  ([docs](agents.md#switching-a-boards-agent-on))
- **Parallel runs**: a board's agent can work up to 8 tickets at once, each in its own worktree
  ([docs](agents.md#board-agent-settings))
- **API key and per-model pauses**: optionally go on on an API key once usage runs out; one model's used-up limit
  pauses only that model's tickets ([docs](agents.md#claude-usage-the-reserve-and-the-api-key))
- **Disk usage**: the overview shows how much disk each board's agent folder takes, and its build output can be
  cleared ([docs](agents.md#machine-resources))
- **Bulk changes**: select several tickets (ctrl/⌘-click, shift-click for a range, or the Select button, which makes
  a tap select on phones) to move, tag, set the priority of or delete them together
- **Live**: changes made by agents or other tabs show up right away (server-sent events)
- **Responsive**: works with a mouse, keyboard or touch (long-press to drag); light, dark and system themes

## Keyboard

Press `?` on a board to see these in the app.

| Key            | Action                                            |
| -------------- | ------------------------------------------------- |
| `/`            | Search                                            |
| `C`            | New ticket                                        |
| `X`            | Select tickets                                    |
| `Esc`          | Stop selecting                                    |
| Arrow keys     | Move focus between cards                          |
| `Enter`        | Open the focused card                             |
| `Shift+←/→`    | Move the focused card a column                    |
| `?`            | Show the shortcuts                                |
| `Space`        | Pick up / drop focused ticket, arrow keys to move |
| `⌘/Ctrl+Enter` | Create ticket / post comment                      |
