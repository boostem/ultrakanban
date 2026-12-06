import { ChevronRightIcon, SendHorizontalIcon, SquareIcon } from 'lucide-react'
import { type FormEvent, type ReactNode, useMemo, useState } from 'react'
import {
  type Activity,
  type AgentRun,
  type Approval,
  type Attachment,
  parseLocalPullRequestUrl,
  parsePullRequestUrl,
  type PullRequest,
  type RunOutcome,
  type RunRecord,
} from '@shared/domain'
import { Markdown } from '@/components/common/Markdown'
import { PullRequestAnchor } from '@/components/common/PullRequestAnchor'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useLiveRun, useTicketActivity, useTicketAttachments, useTicketRuns } from '@/hooks/queries'
import { useStoredState } from '@/hooks/use-stored-state'
import { formatRunOutcome, formatRunTotals } from '@/lib/format'
import { pullRequestName } from '@/lib/pull-request'
import { storageKeys } from '@/lib/storage'
import { modKey } from '@/lib/keys'
import { cn } from '@/lib/utils'
import { useBoardContext } from '../board/board-context'
import { AttachmentViewer } from './attachments'
import { RunSteps } from './RunSteps'
import { RelativeTime } from '@/components/common/RelativeTime'

const FIELD_LABELS: Record<string, string> = {
  title: 'title',
  description: 'description',
  priority: 'priority',
  dueDate: 'due date',
  agentEffort: 'agent effort',
  agentModel: 'agent model',
  tags: 'tags',
}

const PULL_REQUEST_EVENTS = {
  open: 'is open',
  draft: 'was converted to a draft',
  merged: 'was merged',
  closed: 'was closed',
} as const

function PullRequestLink({ url }: { url: string }) {
  const pullRequest = parsePullRequestUrl(url)
  const local = parseLocalPullRequestUrl(url)
  return (
    <PullRequestAnchor href={url} className="text-foreground hover:underline">
      {pullRequest ? `${pullRequest.repo}#${pullRequest.number}` : local ? `#${local.number}` : url}
    </PullRequestAnchor>
  )
}

function describe(entry: Exclude<Activity, { type: 'comment' | 'plan' | 'attachment' }>) {
  switch (entry.type) {
    case 'pull_request': {
      const { event, url } = entry.data
      return event === 'linked' || event === 'unlinked' ? (
        <>
          {event} pull request <PullRequestLink url={url} />
        </>
      ) : (
        <>
          reports pull request <PullRequestLink url={url} /> {PULL_REQUEST_EVENTS[event]}
        </>
      )
    }
    case 'created':
      return <>created this in {entry.data.column}</>
    case 'updated':
      return <>updated {entry.data.fields.map((field) => FIELD_LABELS[field] ?? field).join(', ')}</>
    case 'checked':
      return (
        <>
          {entry.data.checked ? 'checked off' : 'unchecked'} <span className="text-foreground">{entry.data.item}</span>
        </>
      )
    case 'moved':
      return (
        <>
          moved this from {entry.data.from} to <span className="text-foreground">{entry.data.to}</span>
        </>
      )
    case 'claimed':
      return entry.actor === entry.data.assignee ? (
        <>claimed this</>
      ) : (
        <>
          assigned <span className="text-foreground">{entry.data.assignee}</span>
        </>
      )
    case 'released':
      return entry.actor === entry.data.assignee ? <>released this</> : <>unassigned {entry.data.assignee}</>
    case 'archived':
      return <>archived this with the rest of {entry.data.column}</>
    case 'approved':
      return <>approved the plan{entry.data.estimate && <> (size {entry.data.estimate})</>}</>
    case 'stopped':
      return <>stopped the agent&apos;s run{entry.data.step && <> ({entry.data.step})</>}</>
  }
}

function EventLine({ entry, children }: { entry: Activity; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <UserAvatar name={entry.actor} size="xs" />
      <p className="min-w-0">
        <span className="font-medium text-foreground">{entry.actor}</span> {children}
        <span aria-hidden> · </span>
        <RelativeTime className="shrink-0 text-muted-foreground" iso={entry.createdAt} />
      </p>
    </div>
  )
}

interface ActivityItemProps {
  entry: Activity
  attachmentsById: Map<string, Attachment>
  onViewAttachment: (attachment: Attachment) => void
  /** Show only the header line: the plan that waits for approval, shown in full in the banner above. */
  collapsed?: boolean
}

function ActivityItem({ entry, attachmentsById, onViewAttachment, collapsed = false }: ActivityItemProps) {
  if (entry.type === 'comment' || entry.type === 'plan') {
    return (
      <li className="rounded-lg border bg-card">
        <div className={cn('flex items-center gap-2 px-3 py-2 text-xs', !collapsed && 'border-b')}>
          <UserAvatar name={entry.actor} size="xs" />
          <span className="font-medium">{entry.actor}</span>
          {entry.type === 'plan' && (
            <span className="text-muted-foreground">
              posted a plan, size <span className="font-medium text-foreground">{entry.data.estimate}</span>
              {entry.data.held && ', and waits for approval'}
              {collapsed && ' · shown above'}
            </span>
          )}
          <RelativeTime className="shrink-0 text-muted-foreground" iso={entry.createdAt} />
          {entry.type === 'comment' && entry.data.pullRequestComment && (
            <PullRequestAnchor
              href={entry.data.pullRequestComment}
              className="ml-auto text-muted-foreground hover:text-foreground hover:underline"
            >
              also on the pull request
            </PullRequestAnchor>
          )}
        </div>
        {!collapsed && <Markdown className="px-3 py-2.5">{entry.data.body}</Markdown>}
      </li>
    )
  }
  if (entry.type === 'attachment') {
    const attachment = attachmentsById.get(entry.data.attachmentId)
    return (
      <li className="px-1 text-xs text-muted-foreground">
        <EventLine entry={entry}>
          attached{' '}
          {attachment ? (
            <button
              type="button"
              onClick={() => onViewAttachment(attachment)}
              className="rounded-sm text-foreground outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring"
            >
              {attachment.filename}
            </button>
          ) : (
            <>
              <s>{entry.data.filename}</s> (deleted)
            </>
          )}
        </EventLine>
      </li>
    )
  }
  return (
    <li className="px-1 text-xs text-muted-foreground">
      <EventLine entry={entry}>{describe(entry)}</EventLine>
    </li>
  )
}

/** How each outcome of a run looks: runs that failed stand out, finished ones don't need to. */
const OUTCOME_STYLES: Record<RunOutcome, { item: string; label: string }> = {
  finished: { item: '', label: 'text-emerald-700 dark:text-emerald-400' },
  failed: { item: 'border-red-500/40 bg-red-500/5', label: 'text-red-600 dark:text-red-400' },
  timed_out: { item: 'border-red-500/40 bg-red-500/5', label: 'text-red-600 dark:text-red-400' },
  killed: { item: 'border-red-500/40 bg-red-500/5', label: 'text-red-600 dark:text-red-400' },
  stopped: { item: '', label: 'text-muted-foreground' },
  stop_requested: { item: '', label: 'text-muted-foreground' },
  loop_stopped: { item: '', label: 'text-muted-foreground' },
  usage_limit: { item: 'border-amber-500/40 bg-amber-500/5', label: 'text-amber-700 dark:text-amber-400' },
}

/**
 * An agent run on the ticket (see `RunRecord`), collapsed to one line saying how long it took and how it ended; open, it
 * shows the run's final message and the tool calls it made.
 */
function RunItem({ run }: { run: RunRecord }) {
  const [open, setOpen] = useState(false)
  const styles = OUTCOME_STYLES[run.outcome]
  const totals = formatRunTotals(run)

  return (
    <li className={cn('rounded-lg border bg-card text-xs', styles.item)}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')} />
        <UserAvatar name={run.agent} size="xs" />
        <p className="min-w-0 text-muted-foreground">
          <span className="font-medium text-foreground">{run.agent}</span> Run
          {totals && <> · {totals}</>}
          <span aria-hidden> · </span>
          <span className={cn('font-medium', styles.label)}>{formatRunOutcome(run)}</span>
          <span aria-hidden> · </span>
          <RelativeTime className="shrink-0 text-muted-foreground" iso={run.createdAt} />
        </p>
      </button>
      {open && (
        <div className="grid gap-2 border-t px-3 py-2.5">
          {run.message ? (
            <Markdown>{run.message}</Markdown>
          ) : (
            <p className="text-muted-foreground">The run left no final message.</p>
          )}
          {run.steps.length > 0 && <RunSteps run={run} />}
        </div>
      )}
    </li>
  )
}

/**
 * The agent run working the ticket, after what has happened so far: collapsed to its current step; open, it shows the
 * tool calls it has made so far, fetched only then, and updated as it goes on.
 */
function LiveRunItem({ ticketId, agent, run }: { ticketId: string; agent: string | null; run: AgentRun }) {
  const [open, setOpen] = useState(false)
  const { data: live, isPending } = useLiveRun(ticketId, open)

  return (
    <li className="rounded-lg border border-emerald-500/40 bg-card text-xs">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full min-w-0 items-center gap-2 rounded-lg px-3 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')} />
        {agent && <UserAvatar name={agent} size="xs" />}
        <p className="min-w-0 text-muted-foreground">
          {agent && <span className="font-medium text-foreground">{agent} </span>}
          Run
          <span aria-hidden> · </span>
          <span className="font-medium text-emerald-700 dark:text-emerald-400">going on</span>
          {run.step && <> · {run.step}</>}
          <span aria-hidden> · </span>
          started <RelativeTime className="shrink-0 text-muted-foreground" iso={run.startedAt} />
        </p>
      </button>
      {open && (
        <div className="grid gap-2 border-t px-3 py-2.5">
          {live?.steps.length ? (
            <RunSteps run={live} />
          ) : (
            <p className="text-muted-foreground">
              {isPending ? 'Loading its tool calls…' : "No tool calls yet, or its agent doesn't send them."}
            </p>
          )}
        </div>
      )}
    </li>
  )
}

/** The ticket's activity and its agent runs, oldest first: a run shows when it ended, among what happened meanwhile. */
type FeedEntry = { kind: 'activity'; entry: Activity } | { kind: 'run'; run: RunRecord }

type ActivityFilter = 'all' | 'comments'

/** What the Comments filter keeps: the discussion, without machine events and finished runs. */
const isDiscussion = (item: FeedEntry) =>
  item.kind === 'activity' && (item.entry.type === 'comment' || item.entry.type === 'plan')

function feedEntries(activity: Activity[], runs: RunRecord[]): FeedEntry[] {
  const entries: FeedEntry[] = activity.map((entry) => ({ kind: 'activity', entry }))
  for (const run of [...runs].reverse()) {
    const at = entries.findIndex((item) => item.kind === 'activity' && item.entry.createdAt > run.createdAt)
    entries.splice(at === -1 ? entries.length : at, 0, { kind: 'run', run })
  }
  return entries
}

interface CommentComposerProps {
  ticketId: string
  pullRequest: PullRequest | null
  /** The agent run working the ticket: while it goes on, a comment can stop it too, to redirect the agent. */
  run: AgentRun | null
}

/** Half-written comments by ticket, so closing the dialog doesn't lose them (in memory: gone on page reload). */
const commentDrafts = new Map<string, string>()

function CommentComposer({ ticketId, pullRequest, run }: CommentComposerProps) {
  const { actions } = useBoardContext()
  const [body, setBodyState] = useState(() => commentDrafts.get(ticketId) ?? '')
  const setBody = (value: string) => {
    setBodyState(value)
    if (value) commentDrafts.set(ticketId, value)
    else commentDrafts.delete(ticketId)
  }
  const [sending, setSending] = useState(false)
  const [onPullRequest, setOnPullRequest] = useState(false)
  // Merged and closed pull requests aren't where review feedback goes any more.
  const canPostOnPullRequest = pullRequest?.state === 'open' || pullRequest?.state === 'draft'
  // Once a stop is asked for, the run resumes with any new comment anyway.
  const canStopRun = run !== null && !run.stopRequested

  /** Posts the comment; with `stopRun`, then stops the agent's run, which carries on with the comment. */
  const submit = async (event?: FormEvent, stopRun = false) => {
    event?.preventDefault()
    if (!body.trim() || sending) return
    setSending(true)
    const post = stopRun ? actions.commentAndStopRun : actions.addComment
    const comment = await post(ticketId, body.trim(), canPostOnPullRequest && onPullRequest)
    setSending(false)
    if (comment) setBody('')
  }

  return (
    <form onSubmit={submit} className="rounded-lg border bg-card focus-within:border-ring/60">
      <Textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) void submit()
        }}
        // With text in the box, the first Escape leaves the box and the next one closes the dialog (see TicketDialog).
        data-keep-on-escape={body.trim() ? '' : undefined}
        placeholder="Leave a comment… (markdown supported)"
        className="min-h-20 resize-y border-0 bg-transparent! shadow-none focus-visible:ring-0"
      />
      <div className="flex flex-wrap items-center justify-end gap-2 px-2 pb-2">
        {canPostOnPullRequest && (
          <label className="mr-auto flex items-center gap-1.5 px-1 text-xs text-muted-foreground select-none">
            <input
              type="checkbox"
              checked={onPullRequest}
              onChange={(event) => setOnPullRequest(event.target.checked)}
              className="size-3.5 accent-primary"
            />
            Also post on {pullRequestName(pullRequest)}
          </label>
        )}
        <span className="hidden text-xs text-muted-foreground sm:inline">
          <Kbd>{modKey}</Kbd> <Kbd>↵</Kbd> to send
        </span>
        {canStopRun && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!body.trim() || sending}
            title="Post the comment and stop the agent's run: it carries on where it left off, with your comment as new instructions"
            onClick={() => void submit(undefined, true)}
          >
            <SquareIcon />
            Comment and stop run
          </Button>
        )}
        <Button type="submit" size="sm" disabled={!body.trim() || sending}>
          <SendHorizontalIcon />
          Comment
        </Button>
      </div>
    </form>
  )
}

interface ActivityFeedProps extends CommentComposerProps {
  /** Who works the ticket, shown with the run going on. */
  assignee: string | null
  /** Where the ticket is with approval of its plan: a pending plan is shown in full in the banner, not here again. */
  approval: Approval | null
}

const noActivity: Activity[] = []
const noRuns: RunRecord[] = []

export function ActivityFeed({ ticketId, pullRequest, run, assignee, approval }: ActivityFeedProps) {
  const activityQuery = useTicketActivity(ticketId)
  const runsQuery = useTicketRuns(ticketId)
  const activity = activityQuery.data ?? noActivity
  const runs = runsQuery.data ?? noRuns
  const failed = activityQuery.isError || runsQuery.isError
  const loading = !failed && (activityQuery.isPending || runsQuery.isPending)
  const retry = () => {
    void activityQuery.refetch()
    void runsQuery.refetch()
  }
  const { data: attachments = [] } = useTicketAttachments(ticketId)
  const attachmentsById = useMemo(() => new Map(attachments.map((item) => [item.id, item])), [attachments])
  const [storedFilter, setFilter] = useStoredState<ActivityFilter>(storageKeys.activityFilter, 'all')
  const filter: ActivityFilter = storedFilter === 'comments' ? 'comments' : 'all'
  const entries = useMemo(() => {
    const all = feedEntries(activity, runs)
    return filter === 'comments' ? all.filter(isDiscussion) : all
  }, [activity, runs, filter])
  const [viewing, setViewing] = useState<Attachment | null>(null)
  const pendingPlanId = approval === 'pending' ? activity.findLast((entry) => entry.type === 'plan')?.id : undefined

  return (
    <section aria-labelledby="activity-heading" className="grid gap-4">
      <div className="flex items-center justify-between gap-2">
        <h3 id="activity-heading" className="text-sm font-medium">
          Activity
        </h3>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          spacing={0}
          value={filter}
          onValueChange={(value) => value && setFilter(value as ActivityFilter)}
          aria-label="Show"
        >
          <ToggleGroupItem value="all" className="h-7 px-2.5 text-xs">
            All
          </ToggleGroupItem>
          <ToggleGroupItem value="comments" className="h-7 px-2.5 text-xs">
            Comments
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {loading && (
        <div className="grid gap-2" aria-label="Loading the activity" role="status">
          {['w-3/4', 'w-1/2', 'w-2/3'].map((width) => (
            <div key={width} className={cn('h-3 animate-pulse rounded bg-muted', width)} />
          ))}
        </div>
      )}
      {failed && (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <span>Couldn’t load the activity.</span>
          <Button variant="ghost" size="sm" className="h-7 px-2" onClick={retry}>
            Retry
          </Button>
        </div>
      )}
      <ol className="grid gap-3 empty:hidden">
        {entries.map((item) =>
          item.kind === 'run' ? (
            <RunItem key={`run-${item.run.id}`} run={item.run} />
          ) : (
            <ActivityItem
              key={item.entry.id}
              entry={item.entry}
              attachmentsById={attachmentsById}
              onViewAttachment={setViewing}
              collapsed={item.entry.id === pendingPlanId}
            />
          ),
        )}
        {run && <LiveRunItem ticketId={ticketId} agent={assignee} run={run} />}
      </ol>
      {filter === 'comments' && !loading && !failed && entries.length === 0 && (
        <p className="text-sm text-muted-foreground">No comments yet.</p>
      )}
      <CommentComposer key={ticketId} ticketId={ticketId} pullRequest={pullRequest} run={run} />
      <AttachmentViewer ticketId={ticketId} attachment={viewing} onClose={() => setViewing(null)} />
    </section>
  )
}
