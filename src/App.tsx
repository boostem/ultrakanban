import { lazy, Suspense } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Redirect, Route, Switch } from 'wouter'
import { ThemeProvider } from '@/components/app/ThemeProvider'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useLiveUpdates } from '@/hooks/use-live-updates'
import { BoardPage } from '@/pages/BoardPage'
import { HomePage } from '@/pages/HomePage'

// Pages off the board's path load on first visit, keeping them (and react-markdown) out of the board's bundle.
const BoardSettingsPage = lazy(() =>
  import('@/pages/BoardSettingsPage').then((m) => ({ default: m.BoardSettingsPage })),
)
const OverviewPage = lazy(() => import('@/pages/OverviewPage').then((m) => ({ default: m.OverviewPage })))
const PullRequestPage = lazy(() => import('@/pages/PullRequestPage').then((m) => ({ default: m.PullRequestPage })))
const SetupPage = lazy(() => import('@/pages/SetupPage').then((m) => ({ default: m.SetupPage })))

const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 30_000, refetchOnWindowFocus: true } },
})

function Routes() {
  useLiveUpdates()
  return (
    <div className="flex h-dvh flex-col overflow-x-hidden">
      <Suspense fallback={null}>
        <Switch>
          <Route path="/" component={HomePage} />
          {/* Savings was merged into Routing. */}
          <Route path="/overview/savings">
            <Redirect to="/overview/routing" replace />
          </Route>
          <Route path="/overview/:tab?">{({ tab }) => <OverviewPage tab={tab} />}</Route>
          <Route path="/setup" component={SetupPage} />
          <Route path="/b/:boardId/pr/:number/:tab?">
            {({ boardId, number, tab }) => (
              <PullRequestPage key={`${boardId}/${number}`} boardId={boardId} number={Number(number)} tab={tab} />
            )}
          </Route>
          <Route path="/b/:boardId/settings">
            {({ boardId }) => <BoardSettingsPage key={boardId} boardId={boardId} />}
          </Route>
          <Route path="/b/:boardId">{({ boardId }) => <BoardPage key={boardId} boardId={boardId} />}</Route>
          <Route>
            <HomePage />
          </Route>
        </Switch>
      </Suspense>
    </div>
  )
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <TooltipProvider delayDuration={400}>
          <Routes />
          <Toaster position="bottom-right" />
        </TooltipProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}
