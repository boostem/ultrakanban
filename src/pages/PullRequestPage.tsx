import {
  ArrowLeftIcon,
  FileDiffIcon,
  GitMergeIcon,
  GitPullRequestClosedIcon,
  GitPullRequestIcon,
  MessageSquareIcon,
  SquareKanbanIcon,
} from 'lucide-react'
import { useEffect } from 'react'
import { Link } from 'wouter'
import { localPullRequestUrl, type LocalPullRequestState } from '@shared/domain'
import { AppHeader } from '@/components/app/AppHeader'
import { ErrorState, NOT_FOUND_MESSAGE } from '@/components/common/ErrorState'
import { Conversation } from '@/components/pull-request/Conversation'
import { FilesChanged } from '@/components/pull-request/FilesChanged'
import { useBoards, useLocalPullRequest, useLocalPullRequestDiff } from '@/hooks/queries'
import { ApiError, errorMessage } from '@/lib/api'
import { formatDateTime, formatRelative } from '@/lib/format'
import { cn } from '@/lib/utils'

const STATES = {
  open: { label: 'Open', icon: GitPullRequestIcon, className: 'bg-emerald-600' },
  merged: { label: 'Merged', icon: GitMergeIcon, className: 'bg-violet-600' },
  closed: { label: 'Closed', icon: GitPullRequestClosedIcon, className: 'bg-red-600' },
} satisfies Record<LocalPullRequestState, unknown>

function StateBadge({ state }: { state: LocalPullRequestState }) {
  const { label, icon: Icon, className } = STATES[state]
  return (
    <span
      className={cn('inline-flex items-center gap-1 rounded-full px-3 py-1 text-sm font-medium text-white', className)}
    >
      <Icon className="size-4" />
      {label}
    </span>
  )
}

function Branch({ name }: { name: string }) {
  return <code className="rounded-md bg-sky-500/10 px-1.5 py-0.5 text-xs text-sky-700 dark:text-sky-300">{name}</code>
}

function TabLink({ href, active, children }: { href: string; active: boolean; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        '-mb-px flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm',
        active
          ? 'border-orange-500 font-medium text-foreground'
          : 'border-transparent text-muted-foreground hover:text-foreground',
      )}
    >
      {children}
    </Link>
  )
}

/** The header's crumb after the board switcher: `/ Pull request #n`, the first thing to truncate on a narrow screen. */
function Crumb({ number }: { number: number }) {
  return (
    <>
      <span className="shrink-0 text-muted-foreground/40" aria-hidden>
        /
      </span>
      <span className="min-w-10 shrink-[100] truncate px-1 text-sm font-medium sm:px-2" aria-current="page">
        <abbr title="Pull request" className="no-underline sm:hidden">
          PR
        </abbr>
        <span className="max-sm:hidden">Pull request</span> #{number}
      </span>
    </>
  )
}

/** A small link back to the pull request's board, named after it. */
function BoardLink({ boardId, className }: { boardId: string; className?: string }) {
  const { data: boards } = useBoards()
  const name = boards?.find((board) => board.id === boardId)?.name
  return (
    <Link
      href={`/b/${boardId}`}
      className={cn(
        'flex w-fit max-w-full items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline',
        className,
      )}
    >
      <ArrowLeftIcon className="size-4 shrink-0" aria-hidden />
      <span className="truncate">{name ?? 'Back to the board'}</span>
    </Link>
  )
}

/** A board's local pull request (see `LocalPullRequest`), laid out like one on GitHub: Conversation and Files changed. */
export function PullRequestPage({ boardId, number, tab }: { boardId: string; number: number; tab?: string }) {
  const { data: pullRequest, error, isPending, isFetching, refetch } = useLocalPullRequest(boardId, number)
  const { data: diff } = useLocalPullRequestDiff(boardId, number)
  const url = localPullRequestUrl(boardId, number)
  const files = tab === 'files'

  useEffect(() => {
    if (pullRequest) document.title = `${pullRequest.title} · Pull request #${number} · ultrakanban`
  }, [pullRequest, number])

  // Links to a comment (`#comment-<id>`) or a file (`#file-<path>`) scroll to it once it is there.
  const loaded = !!pullRequest
  const diffLoaded = !!diff
  useEffect(() => {
    if (loaded && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView()
  }, [loaded, diffLoaded, files])

  if (isPending) {
    return (
      <>
        <AppHeader boardId={boardId}>
          <Crumb number={number} />
        </AppHeader>
        <p className="py-8 text-center text-sm text-muted-foreground">Loading the pull request…</p>
      </>
    )
  }

  if (!pullRequest) {
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <>
        <AppHeader boardId={boardId}>
          <Crumb number={number} />
        </AppHeader>
        <ErrorState
          title={notFound ? 'Pull request not found' : 'Couldn’t load the pull request'}
          message={notFound ? NOT_FOUND_MESSAGE : errorMessage(error)}
          onRetry={notFound ? undefined : () => void refetch()}
          retrying={isFetching}
        >
          <BoardLink boardId={boardId} />
        </ErrorState>
      </>
    )
  }

  return (
    <>
      <AppHeader boardId={boardId}>
        <Crumb number={number} />
      </AppHeader>
      <main className="flex-1 overflow-y-auto">
        <div className={cn('mx-auto grid gap-4 px-4 py-6', files ? 'max-w-[min(100%,110rem)]' : 'max-w-5xl')}>
          <header className="grid gap-2">
            <BoardLink boardId={boardId} />
            <h1 className="text-2xl font-semibold break-words">
              {pullRequest.title} <span className="font-normal text-muted-foreground">#{pullRequest.number}</span>
            </h1>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
              <StateBadge state={pullRequest.state} />
              <span>
                <span className="font-medium text-foreground">{pullRequest.author}</span>{' '}
                {pullRequest.state === 'merged' ? 'merged' : 'wants to merge'} <Branch name={pullRequest.head} /> into{' '}
                <Branch name={pullRequest.base} />
              </span>
              <span>
                · opened{' '}
                <time dateTime={pullRequest.createdAt} title={formatDateTime(pullRequest.createdAt)}>
                  {formatRelative(pullRequest.createdAt)}
                </time>
              </span>
              {pullRequest.ticketId && (
                <Link
                  href={`/b/${boardId}?ticket=${pullRequest.ticketId}`}
                  className="ml-auto flex items-center gap-1 text-foreground hover:underline"
                >
                  <SquareKanbanIcon className="size-4" />
                  Ticket #{pullRequest.ticketNumber}
                </Link>
              )}
            </div>
          </header>
          <nav className="flex border-b" aria-label="Pull request">
            <TabLink href={url} active={!files}>
              <MessageSquareIcon className="size-4" />
              Conversation
              <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{pullRequest.commentCount}</span>
            </TabLink>
            <TabLink href={`${url}/files`} active={files}>
              <FileDiffIcon className="size-4" />
              Files changed
              {diff && <span className="rounded-full bg-muted px-1.5 text-xs tabular-nums">{diff.files.length}</span>}
            </TabLink>
          </nav>
          {files ? (
            <FilesChanged pullRequest={pullRequest} />
          ) : (
            <Conversation pullRequest={pullRequest} filesUrl={`${url}/files`} />
          )}
        </div>
      </main>
    </>
  )
}
