import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  ListIcon,
  LoaderCircleIcon,
  RotateCcwIcon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'
import { type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { readActor } from '@/lib/actor'
import { cn } from '@/lib/utils'

// The changes tour: every visible change of the December 2026 audit, shown live in the build before it (left) and the
// build after it (right), each running on demo data in an iframe (public/changes-tour/<side>/, see tour-mock/). The
// owner keeps or tosses each one; the choices are saved (GET/PUT /api/changes-tour) for building main from the kept ones.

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
type Decision = 'keep' | 'toss'
interface Saved {
  decisions: Record<string, Decision>
  index: number
}

const VIEWPORTS = { desktop: [1280, 800], wide: [1920, 1000], phone: [390, 844] } as const
const STORAGE_KEY = 'ultrakanban:changes-tour'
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

function useSavedTour() {
  const [saved, setSaved] = useState<Saved>(() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '') as Saved
    } catch {
      return { decisions: {}, index: 0 }
    }
  })
  const [status, setStatus] = useState<'loading' | 'saved' | 'saving' | 'offline'>('loading')
  const timer = useRef<number>(undefined)

  useEffect(() => {
    fetch('/api/changes-tour')
      .then((response) => (response.ok ? (response.json() as Promise<Saved>) : Promise.reject()))
      .then((server) => {
        // The server's copy wins once it has choices: it is the one other devices see.
        if (Object.keys(server.decisions ?? {}).length) setSaved(server)
        setStatus('saved')
      })
      .catch(() => setStatus('offline'))
  }, [])

  const update = useCallback((change: (saved: Saved) => Saved) => {
    setSaved((current) => {
      const next = change(current)
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
      window.clearTimeout(timer.current)
      setStatus('saving')
      timer.current = window.setTimeout(() => {
        fetch('/api/changes-tour', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json', 'X-Actor': readActor() },
          body: JSON.stringify({ decisions: next.decisions, index: next.index }),
        })
          .then((response) => setStatus(response.ok ? 'saved' : 'offline'))
          .catch(() => setStatus('offline'))
      }, 400)
      return next
    })
  }, [])

  return { saved, update, status }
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

function DecisionButtons({
  decision,
  onDecide,
  size = 'lg',
}: {
  decision?: Decision
  onDecide: (d: Decision) => void
  size?: 'lg' | 'sm'
}) {
  return (
    <div className="flex gap-2">
      <Button
        size={size}
        variant={decision === 'toss' ? 'destructive' : 'outline'}
        className={cn(
          size === 'lg' && 'min-w-28',
          decision === 'toss' && 'bg-red-600 text-white hover:bg-red-600/90 dark:bg-red-600',
        )}
        onClick={() => onDecide('toss')}
      >
        <XIcon /> Toss
      </Button>
      <Button
        size={size}
        variant="outline"
        className={cn(
          size === 'lg' && 'min-w-28',
          decision === 'keep' &&
            'border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-600/90 hover:text-white dark:bg-emerald-600',
        )}
        onClick={() => onDecide('keep')}
      >
        <CheckIcon /> Keep
      </Button>
    </div>
  )
}

function Intro({ tour, onStart }: { tour: Tour; onStart: () => void }) {
  return (
    <div className="mx-auto flex max-w-2xl flex-1 flex-col justify-center gap-4 px-6 py-10">
      <h1 className="text-3xl font-semibold">What changed</h1>
      <p className="text-muted-foreground">
        {tour.items.length} visible changes, one at a time. Each shows the{' '}
        <b className="text-foreground">old version</b> on the left and the <b className="text-foreground">new one</b> on
        the right, both live on demo data: click around in either, nothing reaches your boards. Then press{' '}
        <b className="text-foreground">Keep</b> or <b className="text-foreground">Toss</b>.
      </p>
      <p className="text-muted-foreground">
        Your choices save as you go, here and on the server, so you can stop and pick up later on any device. At the end
        you get the list of what you kept; main is then built from only those. Board settings as a full page isn’t in
        here: you already tossed it. {tour.hidden.length} behind-the-scenes changes (server, docs, scripts, code
        clean-up) have nothing to see; you decide those on the last page.
      </p>
      <p className="text-sm text-muted-foreground">
        Keys: <kbd>←</kbd> <kbd>→</kbd> move, <kbd>K</kbd> keep, <kbd>T</kbd> toss.
      </p>
      <div>
        <Button size="lg" onClick={onStart}>
          Start <ArrowRightIcon />
        </Button>
      </div>
    </div>
  )
}

function Row({
  pr,
  title,
  decision,
  onDecide,
  onOpen,
}: {
  pr: number
  title: string
  decision?: Decision
  onDecide: (d: Decision) => void
  onOpen?: () => void
}) {
  return (
    <li className="flex items-center gap-3 border-b py-2 last:border-0">
      <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">#{pr}</span>
      {onOpen ? (
        <button type="button" className="min-w-0 flex-1 truncate text-left text-sm hover:underline" onClick={onOpen}>
          {title}
        </button>
      ) : (
        <span className="min-w-0 flex-1 truncate text-sm">{title}</span>
      )}
      <DecisionButtons size="sm" decision={decision} onDecide={onDecide} />
    </li>
  )
}

function Summary({
  tour,
  saved,
  decide,
  open,
  reset,
}: {
  tour: Tour
  saved: Saved
  decide: (pr: number, d: Decision) => void
  open: (index: number) => void
  reset: () => void
}) {
  const of = (d: Decision | undefined) =>
    tour.items.map((item, index) => ({ item, index })).filter(({ item }) => saved.decisions[item.pr] === d)
  const groups: { title: string; rows: { item: Item; index: number }[]; tone: string }[] = [
    { title: 'Keep', rows: of('keep'), tone: 'text-emerald-700 dark:text-emerald-300' },
    { title: 'Toss', rows: of('toss'), tone: 'text-red-700 dark:text-red-300' },
    { title: 'Not decided yet', rows: of(undefined), tone: 'text-muted-foreground' },
  ]
  const copy = () => {
    const line = (pr: number, title: string) => `- #${pr} ${title}`
    const all = [...tour.items, ...tour.hidden]
    const list = (d: Decision | undefined) =>
      all.filter((x) => saved.decisions[x.pr] === d).map((x) => line(x.pr, x.title))
    const text = [
      `Keep (${list('keep').length}):`,
      ...list('keep'),
      '',
      `Toss (${list('toss').length}):`,
      ...list('toss'),
      '',
      `Not decided (${list(undefined).length}):`,
      ...list(undefined),
    ].join('\n')
    void navigator.clipboard.writeText(text).then(() => toast.success('Copied the list'))
  }
  const hiddenUndecided = tour.hidden.filter((x) => !saved.decisions[x.pr]).length
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto grid max-w-5xl gap-8 px-6 py-8">
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex-1">
            <h1 className="text-2xl font-semibold">Your picks</h1>
            <p className="text-sm text-muted-foreground">
              Saved on the board’s server. Tell Claude when you’re done: main gets only what you kept.
            </p>
          </div>
          <Button variant="outline" onClick={copy}>
            <CopyIcon /> Copy the list
          </Button>
          <Button
            variant="ghost"
            onClick={() => {
              if (confirm('Clear every choice and start again?')) reset()
            }}
          >
            <RotateCcwIcon /> Start over
          </Button>
        </div>
        {groups.map((group) => (
          <section key={group.title}>
            <h2 className={cn('mb-1 text-sm font-semibold', group.tone)}>
              {group.title} ({group.rows.length})
            </h2>
            {group.rows.length ? (
              <ul>
                {group.rows.map(({ item, index }) => (
                  <Row
                    key={item.pr}
                    pr={item.pr}
                    title={item.title}
                    decision={saved.decisions[item.pr]}
                    onDecide={(d) => decide(item.pr, d)}
                    onOpen={() => open(index)}
                  />
                ))}
              </ul>
            ) : (
              <p className="text-sm text-muted-foreground">None.</p>
            )}
          </section>
        ))}
        <section>
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <h2 className="flex-1 text-sm font-semibold">
              Behind the scenes ({tour.hidden.length}
              {hiddenUndecided ? `, ${hiddenUndecided} not decided` : ''})
            </h2>
            <Button size="sm" variant="outline" onClick={() => tour.hidden.forEach((x) => decide(x.pr, 'keep'))}>
              Keep all
            </Button>
            <Button size="sm" variant="outline" onClick={() => tour.hidden.forEach((x) => decide(x.pr, 'toss'))}>
              Toss all
            </Button>
          </div>
          <p className="mb-2 text-sm text-muted-foreground">
            Server, docs, scripts and code clean-up: nothing changes on screen.
          </p>
          <ul>
            {tour.hidden.map((x) => (
              <li key={x.pr} className="border-b py-2 last:border-0">
                <div className="flex items-center gap-3">
                  <span className="w-12 shrink-0 text-xs text-muted-foreground tabular-nums">#{x.pr}</span>
                  <span className="min-w-0 flex-1 text-sm">{x.title}</span>
                  <DecisionButtons size="sm" decision={saved.decisions[x.pr]} onDecide={(d) => decide(x.pr, d)} />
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
  const { saved, update, status } = useSavedTour()
  const [screen, setScreen] = useState<'intro' | 'item' | 'summary'>(() =>
    Object.keys(saved.decisions).length ? 'item' : 'intro',
  )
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
  const index = Math.min(saved.index, Math.max(items.length - 1, 0))
  const item = items[index]
  const view = item?.views[Math.min(viewIndex, item.views.length - 1)]
  const decided = items.filter((x) => saved.decisions[x.pr]).length

  const go = useCallback(
    (next: number) => {
      setViewIndex(0)
      if (next >= items.length) return setScreen('summary')
      setScreen('item')
      update((s) => ({ ...s, index: Math.max(0, next) }))
    },
    [items.length, update],
  )
  const decide = useCallback(
    (pr: number, d: Decision) => update((s) => ({ ...s, decisions: { ...s.decisions, [pr]: d } })),
    [update],
  )
  const decideHere = useCallback(
    (d: Decision) => {
      if (!item) return
      decide(item.pr, d)
      window.setTimeout(() => go(index + 1), 180)
    },
    [decide, go, index, item],
  )

  useEffect(() => {
    if (screen !== 'item') return
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLElement && event.target.closest('input,textarea,[contenteditable]')) return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      if (event.key === 'ArrowRight') go(index + 1)
      else if (event.key === 'ArrowLeft') go(index - 1)
      else if (event.key === 'k' || event.key === 'K') decideHere('keep')
      else if (event.key === 't' || event.key === 'T') decideHere('toss')
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [screen, go, index, decideHere])

  let body: ReactNode
  if (loadError) body = <p className="m-auto text-sm text-muted-foreground">Couldn’t load the tour: {loadError}</p>
  else if (!tour) body = <LoaderCircleIcon className="m-auto size-5 animate-spin text-muted-foreground" />
  else if (screen === 'intro') body = <Intro tour={tour} onStart={() => go(index)} />
  else if (screen === 'summary')
    body = (
      <Summary
        tour={tour}
        saved={saved}
        decide={decide}
        open={(i) => go(i)}
        reset={() => {
          update(() => ({ decisions: {}, index: 0 }))
          setScreen('intro')
        }}
      />
    )
  else if (item && view)
    body = (
      <>
        <div className="shrink-0 border-b px-4 py-3 lg:px-6">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <span className="rounded-full border px-2 py-0.5">{item.area}</span>
            <a href={PR_URL + item.pr} target="_blank" rel="noreferrer" className="hover:underline">
              #{item.pr}
            </a>
            {saved.decisions[item.pr] && (
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 font-medium',
                  saved.decisions[item.pr] === 'keep'
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-red-500/15 text-red-700 dark:text-red-300',
                )}
              >
                {saved.decisions[item.pr] === 'keep' ? 'Kept' : 'Tossed'}
              </span>
            )}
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
          <div className="flex flex-1 justify-center">
            <DecisionButtons decision={saved.decisions[item.pr]} onDecide={decideHere} />
          </div>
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
            className="h-full bg-emerald-600 transition-[width]"
            style={{ width: `${items.length ? (decided / items.length) * 100 : 0}%` }}
          />
        </div>
        <span className="flex-1 sm:hidden" />
        {tour && (
          <span className="text-xs text-muted-foreground tabular-nums max-lg:hidden">
            {Object.values(saved.decisions).filter((d) => d === 'keep').length} kept ·{' '}
            {Object.values(saved.decisions).filter((d) => d === 'toss').length} tossed · {items.length - decided} to go
          </span>
        )}
        <span className="text-xs text-muted-foreground max-md:hidden">
          {status === 'saving'
            ? 'Saving…'
            : status === 'offline'
              ? 'Saved in this browser only'
              : status === 'saved'
                ? 'Saved'
                : ''}
        </span>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setScreen(screen === 'summary' ? 'item' : 'summary')}
          disabled={!tour}
        >
          <ListIcon /> {screen === 'summary' ? 'Back to the tour' : 'All picks'}
        </Button>
      </header>
      {body}
    </div>
  )
}
