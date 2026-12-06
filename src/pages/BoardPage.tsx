import { useEffect } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { AppHeader } from '@/components/app/AppHeader'
import { BoardProvider } from '@/components/board/BoardProvider'
import { BoardView } from '@/components/board/BoardView'
import { BoardMenu } from '@/components/boards/BoardMenu'
import { ErrorState, NOT_FOUND_MESSAGE } from '@/components/common/ErrorState'
import { Button } from '@/components/ui/button'
import { useBoard } from '@/hooks/queries'
import { useStoredState } from '@/hooks/use-stored-state'
import { ApiError, errorMessage } from '@/lib/api'
import { storageKeys } from '@/lib/storage'

export function BoardPage({ boardId }: { boardId: string }) {
  const { data, error, isPending, isFetching, refetch } = useBoard(boardId)
  const [, setLastBoard] = useStoredState<string | null>(storageKeys.lastBoard, null)

  // Saved when the board loads and when its tab gets focus, not on every refetch: `data` changes with each live
  // update, so tabs open on other boards would keep overwriting the board the home page opens.
  const loaded = !!data
  useEffect(() => {
    if (!loaded) return
    const save = () => setLastBoard(boardId)
    save()
    window.addEventListener('focus', save)
    return () => window.removeEventListener('focus', save)
  }, [loaded, boardId, setLastBoard])

  useEffect(() => {
    if (data) document.title = `${data.board.name} · ultrakanban`
  }, [data])

  // A failed refetch keeps the loaded board: tell the user instead of replacing it.
  useEffect(() => {
    if (error && data) {
      toast.error(`Couldn’t refresh the board: ${errorMessage(error)}`, { id: `board-refetch-${boardId}` })
    }
  }, [error, data, boardId])

  if (isPending) return <AppHeader boardId={boardId} />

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
        <BoardMenu />
      </AppHeader>
      <BoardView />
    </BoardProvider>
  )
}
