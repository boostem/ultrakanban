import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppFrame } from '../../frame/AppFrame'
import { DESKTOP } from '../../frame/sizes'
import { useCamera, type Shot } from '../../frame/use-camera'
import { APP_LAG, useFrameHandle } from '../../frame/use-frame-handle'
import { useFrame, useLoading, useTimeline } from '../../stage/clock'
import { BOARD, PERSON } from '../../story/ids'
import { useAppAnimationsOnClock } from '../04-ticket/shared'
import { untilScrolled, useBoardOnReview } from '../08-merge/shared'
import { merged, openingWorld } from './shared'
import type { DemoWorld } from '../../mock/world'

type Handle = ReturnType<typeof useFrameHandle>

/** How much the app is dimmed under a title card, so that the type stands on a calm ground. */
const DIM = 0.4

/**
 * A layer of the scene: shown from frame `from` to frame `until`, dimmed under the title card. The layers stand on one
 * another and each is mounted from the start (the app loads while the scene is mounted early), so one is switched on a
 * frame early: an iframe layer is painted and removed one frame late.
 */
function Layer({ from, until, children }: { from: number; until: number; children: ReactNode }) {
  const frame = useFrame()
  const shown = frame >= from - 1 && frame < until - 1
  return (
    <div style={{ position: 'absolute', inset: 0, visibility: shown ? 'visible' : 'hidden', opacity: DIM }}>
      {children}
    </div>
  )
}

/**
 * Scrolls the board sideways to bring `target` to the middle of the frame while the scene loads, and holds the scene at
 * frame 0 until that is drawn: the desktop frame shows four of the board's columns, and a close shot of the one at its
 * edge would show the frame's edge. With `null` it does nothing.
 */
function useBoardCentered(app: Handle, target: string | null): boolean {
  const [scrolled] = useState(() => {
    let resolve!: () => void
    const promise = new Promise<void>((onResolve) => (resolve = onResolve))
    return { promise, resolve }
  })
  useLoading(scrolled.promise)
  const asked = useRef(false)
  const isCentered = () => {
    const rect = target ? app.rectInFrame(target) : null
    return !target || (!!rect && Math.abs(rect.x + rect.width / 2 - DESKTOP.width / 2) < DESKTOP.width / 8)
  }
  const centered = isCentered()
  useLayoutEffect(() => {
    if (!centered && !asked.current && app.rectInFrame(target!)) {
      asked.current = true
      app.scrollTo(target!)
    }
    // The scroll is instant, but not a change the frame's handle hears of: measure again here. The scene's next render
    // (once the clock starts) gives the first shot the board where it now is.
    if (isCentered()) scrolled.resolve()
  })
  return centered
}

type Props = {
  id: string
  from: number
  until: number
  /** The camera's shots, from the frame's handle. */
  shots: (app: Handle) => Shot[]
  /** The board's column to bring to the middle of the frame. */
  center?: string
  /** The world, `openingWorld` by default. */
  world?: () => DemoWorld
}

/** A small crop of the board at `shipped`: the shots say which part. */
export function Crop({ id, from, until, shots, center, world: makeWorld = openingWorld }: Props) {
  const [world] = useState(makeWorld)
  const app = useFrameHandle(id)
  const centered = useBoardCentered(app, center ?? null)
  useAppAnimationsOnClock(id)
  const list = shots(app)
  // Until the board is scrolled the first shot waits for a target that isn't there.
  const camera = useCamera(id, centered ? list : [{ ...list[0], to: untilScrolled }, ...list.slice(1)])
  return (
    <Layer from={from} until={until}>
      <AppFrame id={id} {...DESKTOP} world={world} route={`/b/${BOARD}`} actor={PERSON} camera={camera} />
    </Layer>
  )
}

type MergeProps = Props & {
  /** The frame the card is merged on, as the app draws it. */
  mergeAt: number
}

/** The same board with Review and Done in view, where the tour's card is merged and goes from one to the other. */
export function MergeCrop({ id, from, until, mergeAt, shots }: MergeProps) {
  const [world] = useState(openingWorld)
  const app = useFrameHandle(id)
  const scrolled = useBoardOnReview(app, DESKTOP.width)
  useAppAnimationsOnClock(id)
  const list = shots(app)
  // Until the board is scrolled the first shot waits for a target that isn't there.
  const camera = useCamera(id, scrolled ? list : [{ ...list[0], to: untilScrolled }, ...list.slice(1)])
  useTimeline([{ at: mergeAt - APP_LAG, run: () => app.update(merged) }])
  return (
    <Layer from={from} until={until}>
      <AppFrame id={id} {...DESKTOP} world={world} route={`/b/${BOARD}`} actor={PERSON} camera={camera} />
    </Layer>
  )
}
