import { ArrowLeftIcon } from 'lucide-react'
import { useEffect } from 'react'
import { Link, useLocation } from 'wouter'
import { AppHeader } from '@/components/app/AppHeader'
import { BoardProvider } from '@/components/board/BoardProvider'
import { BoardSettingsForm } from '@/components/boards/BoardSettingsForm'
import { ErrorState, NOT_FOUND_MESSAGE } from '@/components/common/ErrorState'
import { Button } from '@/components/ui/button'
import { useBoard } from '@/hooks/queries'
import { ApiError, errorMessage } from '@/lib/api'

/** The header's crumb after the board switcher: `/ Settings`. */
function Crumb() {
  return (
    <>
      <span className="shrink-0 text-muted-foreground/40" aria-hidden>
        /
      </span>
      <span className="min-w-10 shrink-[100] truncate px-1 text-sm font-medium sm:px-2" aria-current="page">
        Settings
      </span>
    </>
  )
}

/** A board's settings as a page of their own, opened from the board menu; Cancel and Save go back to the board. */
export function BoardSettingsPage({ boardId }: { boardId: string }) {
  const { data, error, isPending, isFetching, refetch } = useBoard(boardId)
  const [, navigate] = useLocation()
  const boardUrl = `/b/${boardId}`
  const name = data?.board.name

  useEffect(() => {
    if (name) document.title = `Settings · ${name} · ultrakanban`
  }, [name])

  if (isPending) {
    return (
      <AppHeader boardId={boardId}>
        <Crumb />
      </AppHeader>
    )
  }

  if (!data) {
    const notFound = error instanceof ApiError && error.status === 404
    return (
      <>
        <AppHeader />
        <ErrorState
          title={notFound ? 'Board not found' : 'Couldn’t load the board'}
          message={notFound ? NOT_FOUND_MESSAGE : errorMessage(error)}
          onRetry={notFound ? undefined : () => void refetch()}
          retrying={isFetching}
        >
          <Button asChild variant="outline">
            <Link href="/">Go to boards</Link>
          </Button>
        </ErrorState>
      </>
    )
  }

  return (
    <BoardProvider detail={data}>
      <AppHeader boardId={boardId}>
        <Crumb />
      </AppHeader>
      <BoardSettingsForm
        onClose={() => navigate(boardUrl)}
        header={
          <header className="grid gap-2">
            <Link
              href={boardUrl}
              className="flex w-fit max-w-full items-center gap-1 text-sm text-muted-foreground hover:text-foreground hover:underline"
            >
              <ArrowLeftIcon className="size-4 shrink-0" aria-hidden />
              <span className="truncate">{data.board.name}</span>
            </Link>
            <h1 className="text-2xl font-semibold">Board settings</h1>
          </header>
        }
      />
    </BoardProvider>
  )
}
