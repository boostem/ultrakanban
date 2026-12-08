import {
  ArrowLeftIcon,
  ArrowRightIcon,
  ExternalLinkIcon,
  ListIcon,
  LoaderCircleIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

// The changes tour: every visible change of the December 2026 audit, shown live in the build before it (left) and the
// build after it (right), each running on demo data in an iframe (public/changes-tour/<side>/, see tour-mock/). The
// owner steps through them with Back and Next; where they are is kept in this browser.

type Side = 'before' | 'after'
type Step = Record<string, unknown>
interface SideView {
  start?: string
  profile?: string
  steps?: Step[]
  storage?: Record<string, unknown>
}
interface View extends SideView {
  label?: string
  /** What to look at or try in this view. */
  look?: string
  viewport?: 'desktop' | 'wide' | 'phone'
  theme?: 'light' | 'dark'
  before?: SideView
  after?: SideView
}
interface Item {
  pr: number
  area: string
  title: string
  what: string
  views: View[]
}
interface Hidden {
  pr: number
  title: string
  what: string
}
interface Tour {
  items: Item[]
  hidden: Hidden[]
}
const VIEWPORTS = { desktop: [1280, 800], wide: [1920, 1000], phone: [390, 844] } as const
const STORAGE_KEY = 'ultrakanban:changes-tour-index'
const PR_URL = 'https://github.com/boostem/ultrakanban/pull/'

function currentTheme(): 'light' | 'dark' {
  try {
    const theme = JSON.parse(localStorage.getItem('ultrakanban:theme') ?? '"system"')
    if (theme === 'light' || theme === 'dark') return theme
  } catch {
    // fall through to the system's
  }
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function frameSrc(side: Side, view: View, theme: string) {
  const own = view[side] ?? {}
  const params = new URLSearchParams({ start: own.start ?? view.start ?? '/', theme: view.theme ?? theme })
  const profile = [view.profile, own.profile].filter(Boolean).join(',')
  if (profile) params.set('profile', profile)
  const steps = own.steps ?? view.steps
  if (steps?.length) params.set('steps', JSON.stringify(steps))
  const storage = { ...view.storage, ...own.storage }
  if (Object.keys(storage).length) params.set('storage', JSON.stringify(storage))
  return `/changes-tour/${side}/index.html?${params}`
}

function useTourIndex() {
  const [index, setIndex] = useState(() => Number(localStorage.getItem(STORAGE_KEY)) || 0)
  const update = useCallback((next: number) => {
    localStorage.setItem(STORAGE_KEY, String(next))
    setIndex(next)
  }, [])
  return [index, update] as const
}

/** One side's live app, scaled to fit its pane. */
function Frame({ side, view, theme }: { side: Side; view: View; theme: string }) {
  const [width, height] = VIEWPORTS[view.viewport ?? 'desktop']
  const pane = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  // Desktop views fill the pane's width and as much height as it has; a phone keeps its own shape.
  const [fit, setFit] = useState<{ scale: number; height: number }>({ scale: 0.5, height })
  const [nonce, setNonce] = useState(0)
  // Which load of the frame said it was ready, and whether its steps reached the spot.
  const [loaded, setLoaded] = useState<{ load: string; error: string | null } | null>(null)
  const src = frameSrc(side, view, theme)
  const load = `${src}#${nonce}`
  const ready = loaded?.load === load
  const error = ready ? loaded.error : null

  useLayoutEffect(() => {
    const element = pane.current
    if (!element) return
    const measure = () => {
      if (view.viewport === 'phone') {
        setFit({ scale: Math.min(element.clientWidth / width, element.clientHeight / height, 1), height })
        return
      }
      const scale = Math.min(element.clientWidth / width, 1)
      setFit({ scale, height: Math.max(height * 0.75, element.clientHeight / scale) })
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [width, height, view.viewport])

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !event.data?.tourFrame) return
      setLoaded({ load, error: event.data.error ?? null })
    }
    window.addEventListener('message', onMessage)
    // A side that never says it's ready is shown anyway.
    const fallback = window.setTimeout(() => setLoaded((s) => (s?.load === load ? s : { load, error: null })), 15000)
    return () => {
      window.removeEventListener('message', onMessage)
      window.clearTimeout(fallback)
    }
  }, [load])

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-xl border bg-muted/30">
      <div
        className={cn(
          'flex h-9 shrink-0 items-center gap-2 border-b px-3 text-xs font-semibold tracking-wider',
          side === 'before'
            ? 'bg-red-500/10 text-red-700 dark:text-red-300'
            : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
        )}
      >
        {side === 'before' ? 'BEFORE' : 'AFTER'}
        <span className="font-normal tracking-normal text-muted-foreground">
          {side === 'before' ? 'how it was' : 'with this change'}
        </span>
        {error && (
          <span
            className="flex items-center gap-1 font-normal tracking-normal text-amber-700 dark:text-amber-300"
            title={error}
          >
            <TriangleAlertIcon className="size-3.5" /> didn’t reach the exact spot
          </span>
        )}
        <span className="flex-1" />
        <Button variant="ghost" size="icon-xs" title="Start this side again" onClick={() => setNonce((n) => n + 1)}>
          <RotateCcwIcon />
        </Button>
        <Button variant="ghost" size="icon-xs" title="Open full size in a new tab" asChild>
          <a href={src} target="_blank" rel="noreferrer">
            <ExternalLinkIcon />
          </a>
        </Button>
      </div>
      <div ref={pane} className="relative min-h-0 flex-1 overflow-hidden">
        <div
          className="absolute top-0 left-1/2 origin-top overflow-hidden rounded-b-md shadow-sm"
          style={{ width, height: fit.height, transform: `translateX(-50%) scale(${fit.scale})` }}
        >
          <iframe
            key={load}
            ref={frame}
            src={src}
            title={`${side === 'before' ? 'Before' : 'After'}: live app on demo data`}
            className="size-full border-0 bg-background"
          />
        </div>
        {!ready && (
          <div className="absolute inset-0 flex items-center justify-center bg-background/70 text-sm text-muted-foreground">
            <LoaderCircleIcon className="mr-2 size-4 animate-spin" /> Opening the {side === 'before' ? 'old' : 'new'}{' '}
            version…
          </div>
        )}
      </div>
    </section>
  )
}

function Intro({ tour, onStart }: { tour: Tour; onStart: () => void }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-10">
      <h1 className="text-3xl font-semibold">What changed</h1>
      <p className="text-muted-foreground">
        {tour.items.length} visible changes, one at a time. Each shows the{' '}
        <b className="text-foreground">old version</b> on the left and the <b className="text-foreground">new one</b> on
        the right, both live on demo data: click around in either, nothing reaches your boards.
      </p>
      <p className="text-muted-foreground">
        {tour.hidden.length} behind-the-scenes changes (server, docs, scripts, code clean-up) have nothing to see; they
        are listed under All changes.
      </p>
      <p className="text-sm text-muted-foreground">
        Keys: <kbd>←</kbd> <kbd>→</kbd> move.
      </p>
      <div>
        <Button size="lg" onClick={onStart}>
          Start <ArrowRightIcon />
        </Button>
      </div>
    </div>
  )
}

function AllChanges({ tour, open }: { tour: Tour; open: (index: number) => void }) {
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-8 px-6 py-8">
        <section>
          <h1 className="mb-2 text-2xl font-semibold">All changes ({tour.items.length})</h1>
          <ul>
            {tour.items.map((item, index) => (
              <li key={item.pr} className="flex items-center gap-3 border-b py-2 last:border-0">
                <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">#{item.pr}</span>
                <span className="w-28 shrink-0 truncate text-xs text-muted-foreground">{item.area}</span>
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate text-left text-sm hover:underline"
                  onClick={() => open(index)}
                >
                  {item.title}
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2 className="mb-1 text-sm font-semibold">Behind the scenes ({tour.hidden.length})</h2>
          <p className="mb-2 text-sm text-muted-foreground">
            Server, docs, scripts and code clean-up: nothing changes on screen.
          </p>
          <ul>
            {tour.hidden.map((x) => (
              <li key={x.pr} className="border-b py-2 last:border-0">
                <div className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">#{x.pr}</span>
                  <span className="min-w-0 flex-1 text-sm">{x.title}</span>
                </div>
                <p className="mt-0.5 ml-15 text-xs text-muted-foreground">{x.what}</p>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </div>
  )
}

export function ChangesTourPage() {
  const [tour, setTour] = useState<Tour | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [savedIndex, setSavedIndex] = useTourIndex()
  const [screen, setScreen] = useState<'intro' | 'item' | 'all'>(() => (savedIndex ? 'item' : 'intro'))
  const [viewIndex, setViewIndex] = useState(0)
  const [showSide, setShowSide] = useState<Side>('after')
  const [theme] = useState(currentTheme)

  useEffect(() => {
    document.title = 'What changed · ultrakanban'
    fetch('/changes-tour/tour.json')
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error(response.statusText))))
      .then(setTour)
      .catch((error: Error) => setLoadError(error.message))
  }, [])

  const items = tour?.items ?? []
  const index = Math.min(savedIndex, Math.max(items.length - 1, 0))
  const item = items[index]
  const view = item?.views[Math.min(viewIndex, item.views.length - 1)]

  const go = useCallback(
    (next: number) => {
      setViewIndex(0)
      if (next >= items.length) return setScreen('all')
      setScreen('item')
      setSavedIndex(Math.max(0, next))
    },
    [items.length, setSavedIndex],
  )

  useEffect(() => {
    if (screen !== 'item') return
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,[contenteditable]')) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'ArrowRight') go(index + 1)
      else if (event.key === 'ArrowLeft') go(index - 1)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, go, index])

  let body: ReactNode
  if (loadError) body = <p className="m-auto text-sm text-muted-foreground">Couldn’t load the tour: {loadError}</p>
  else if (!tour) body = <LoaderCircleIcon className="m-auto size-5 animate-spin text-muted-foreground" />
  else if (screen === 'intro') body = <Intro tour={tour} onStart={() => go(index)} />
  else if (screen === 'all') body = <AllChanges tour={tour} open={(i) => go(i)} />
  else if (item && view)
    body = (
      <>
        <div className="shrink-0 border-b px-4 py-3 lg:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="rounded-full border px-2 py-0.5">{item.area}</span>
            <a href={PR_URL + item.pr} target="_blank" rel="noreferrer" className="hover:underline">
              #{item.pr}
            </a>
          </div>
          <h1 className="mt-1 text-lg font-semibold sm:text-xl">{item.title}</h1>
          <p className="mt-1 max-w-5xl text-sm text-muted-foreground">{item.what}</p>
          {(item.views.length > 1 || view.look) && (
            <div className="mt-2 flex flex-wrap items-center gap-2">
              {item.views.length > 1 &&
                item.views.map((v, i) => (
                  <Button
                    key={i}
                    size="xs"
                    variant={v === view ? 'secondary' : 'ghost'}
                    className={cn(v === view && 'ring-1 ring-border')}
                    onClick={() => setViewIndex(i)}
                  >
                    {v.label ?? `View ${i + 1}`}
                  </Button>
                ))}
              {view.look && <span className="text-sm text-amber-700 dark:text-amber-300">👀 {view.look}</span>}
            </div>
          )}
        </div>
        <div className="flex shrink-0 justify-center gap-1 border-b py-1.5 md:hidden">
          {(['before', 'after'] as const).map((side) => (
            <Button
              key={side}
              size="xs"
              variant={showSide === side ? 'secondary' : 'ghost'}
              onClick={() => setShowSide(side)}
            >
              {side === 'before' ? 'Before' : 'After'}
            </Button>
          ))}
        </div>
        <div className="flex min-h-0 flex-1 gap-3 p-3">
          {(['before', 'after'] as const).map((side) => (
            <div key={side} className={cn('flex min-h-0 min-w-0 flex-1', showSide !== side && 'max-md:hidden')}>
              <Frame side={side} view={view} theme={theme} />
            </div>
          ))}
        </div>
        <div className="flex shrink-0 items-center gap-2 border-t px-3 py-2.5 lg:px-6">
          <Button variant="outline" size="lg" onClick={() => go(index - 1)} disabled={index === 0}>
            <ArrowLeftIcon /> <span className="max-sm:hidden">Back</span>
          </Button>
          <span className="flex-1 text-center text-sm text-muted-foreground tabular-nums">
            {index + 1} of {items.length}
          </span>
          <Button variant="outline" size="lg" onClick={() => go(index + 1)}>
            <span className="max-sm:hidden">{index === items.length - 1 ? 'Finish' : 'Next'}</span> <ArrowRightIcon />
          </Button>
        </div>
      </>
    )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-3 lg:px-6">
        <Link href="/" className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeftIcon className="size-4" /> <span className="max-sm:hidden">Boards</span>
        </Link>
        <span className="font-semibold">What changed</span>
        {tour && screen === 'item' && (
          <span className="text-sm text-muted-foreground tabular-nums">
            {index + 1} / {items.length}
          </span>
        )}
        <div className="mx-2 hidden h-1.5 max-w-64 flex-1 overflow-hidden rounded-full bg-muted sm:block">
          <div
            className="h-full bg-primary transition-[width]"
            style={{ width: `${items.length ? ((index + 1) / items.length) * 100 : 0}%` }}
          />
        </div>
        <span className="flex-1" />
        <Button
          variant="outline"
          size="sm"
          onClick={() => setScreen(screen === 'all' ? 'item' : 'all')}
          disabled={!tour}
        >
          <ListIcon /> {screen === 'all' ? 'Back to the tour' : 'All changes'}
        </Button>
      </header>
      {body}
    </div>
  )
}
