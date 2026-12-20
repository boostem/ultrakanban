import { useState } from 'react'
import { playSound, useSound } from '../../audio/cues'
import { AppFrame } from '../../frame/AppFrame'
import { DESKTOP } from '../../frame/sizes'
import { useCamera } from '../../frame/use-camera'
import { APP_LAG, useFrameHandle } from '../../frame/use-frame-handle'
import { Caption, Flash, Logo, SceneShell } from '../../kit'
import { useFrame, useTimeline } from '../../stage/clock'
import { beats, interpolate } from '../../stage/motion'
import { motion } from '../../stage/tokens'
import { BOARD, PERSON } from '../../story/ids'
import { Scroller } from './Scroller'
import { Veil } from './Veil'
import { APP_STORAGE, hop, HOPS, hopFrames, openingWorld } from './shared'
import { Terminals } from './Terminals'
import { PULL_BACK } from './windows'

/*
 * The long cut, 12 seconds. 0–8 s: terminals slam in on the beats and pile up (see Terminals), caption 1 and then 2,
 * and a riser from 6.5 s. 8 s: the smash cut to the Lumen board, tilted, with tickets hopping from column to column
 * by themselves, one every 7 or 8 frames, while the camera pushes in. 9 s: the logo; 10 s: the last caption; the last
 * 15 frames are still.
 */

const CUT = beats(16) // 8 s
const LOGO = beats(18) // 9 s
const LAST_CAPTION = beats(20) // 10 s
const HOLD = beats(23) // the last second stands still: the hops are over by here
const HOP_AT = hopFrames(CUT + 7, HOPS.length)
/** The hops that carry a sound: those on a beat, but for the one the logo's impact is on. */
const HOP_SOUNDS = [beats(17), beats(19), beats(21), beats(22)]

export default function HookLong() {
  const frame = useFrame()
  const [world] = useState(openingWorld)
  const app = useFrameHandle('app')
  // The board is on screen from the cut: wide, and pushing in from there.
  const camera = useCamera('app', [
    { at: 0, to: 'wide' },
    { at: CUT, to: 'wide', move: 'cut' },
  ])
  // Turned at first, and turning back as the camera pushes in.
  const tilt = interpolate(frame, [CUT, HOLD], [1, 0.45], motion.glide)

  // Metal for each window, on its beat; the kit's own typing sounds are off.
  useSound(0, 'slide-metal')
  useSound(beats(1), 'slide-metal')
  useSound(beats(2), 'slide-metal')
  useSound(beats(3), 'slide-metal')
  useSound(beats(4), 'slide-metal')
  useSound(beats(8), 'slide-metal')
  useSound(beats(10), 'slide-metal')
  useSound(beats(11), 'slide-metal')
  useSound(beats(12), 'slide-metal')
  useSound(beats(14), 'slide-metal')
  useSound(beats(15), 'slide-metal')
  useSound(PULL_BACK, 'whoosh', { gain: 0.7 })
  useSound(beats(13), 'rise')
  useSound(CUT, 'hit')
  useTimeline([
    ...HOPS.map((each, i) => ({ at: HOP_AT[i] - APP_LAG, run: () => app.update(hop(each)) })),
    ...HOP_SOUNDS.map((at) => ({ at, run: () => playSound('slide-metal') })),
  ])

  return (
    <SceneShell
      scrim="bottom"
      caption={
        <>
          <Caption index={0} until={beats(8)} />
          <Caption index={1} from={beats(8)} until={CUT} />
          <Caption index={2} from={LOGO} until={LAST_CAPTION + 3} />
          <Caption index={3} from={LAST_CAPTION} />
        </>
      }
    >
      <Terminals until={CUT} />
      {/* The app is there from the start, so that it has loaded, and seen from the cut. */}
      <div style={{ position: 'absolute', inset: 0, opacity: frame >= CUT ? 1 : 0 }}>
        <AppFrame
          id="app"
          {...DESKTOP}
          world={world}
          route={`/b/${BOARD}`}
          actor={PERSON}
          storage={APP_STORAGE}
          camera={camera}
          tilt={{ x: 5 * tilt, y: -10 * tilt }}
        />
      </div>
      <Flash at={CUT} />
      {/* The logo stands on the board dimmed behind it. */}
      <Scroller id="app" />
      <Veil at={LOGO} />
      <Logo at={LOGO} />
    </SceneShell>
  )
}
