import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { CUTS, FPS, type CutId } from './config'
import { Controls } from './Controls'
import { extraSceneIds } from './scenes'
import { createSession, type Params, type Session } from './session'
import { Stage } from './stage/Stage'
import { color, font, space, type } from './stage/tokens'
import { cutTimeline } from './timeline'

/** The page: the bare stage for the render script, or the stage with the preview's controls. */
export function Demo({ params, initialSession }: { params: Params; initialSession: Session | null }) {
  const [session, setSession] = useState(initialSession)
  const [guides, setGuides] = useState(params.guides)

  if (!session) return <UnknownScene params={params} />
  if (params.render) return <Stage session={session} scale={1} guides={guides} />

  const switchCut = (cut: CutId) => {
    // Go on at the same scene, or at the one after it when this cut doesn't have it.
    const { id } = session.playback.current.scene
    const start = cutTimeline(cut).find((scene) => scene.id >= id)?.startFrame ?? 0
    const next = createSession({ ...params, cut, seconds: start / FPS })
    const url = new URL(location.href)
    url.searchParams.set('cut', cut)
    url.searchParams.delete('t')
    history.replaceState(null, '', url)
    if (next && !session.playback.playing) next.playback.pause()
    setSession(next)
  }
  return <Preview key={session.cut} session={session} guides={guides} onGuides={setGuides} onCut={switchCut} />
}

type PreviewProps = {
  session: Session
  guides: boolean
  onGuides: (on: boolean) => void
  onCut: (cut: CutId) => void
}

function Preview({ session, guides, onGuides, onCut }: PreviewProps) {
  const area = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(0)
  const { width, height } = CUTS[session.cut]

  useLayoutEffect(() => {
    const element = area.current!
    const fit = () => setScale(Math.min(element.clientWidth / width, element.clientHeight / height))
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(element)
    return () => observer.disconnect()
  }, [width, height])

  useEffect(() => {
    const { playback } = session
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return
      if (event.key === ' ') {
        // A focused button takes the space key itself.
        if (event.target instanceof Element && event.target.closest('button')) return
        if (!event.repeat) playback.toggle()
      } else if (event.key === 'ArrowLeft') {
        playback.jumpTo(Math.max(0, playback.current.index - 1))
      } else if (event.key === 'ArrowRight') {
        if (playback.current.index < playback.scenes.length - 1) playback.jumpTo(playback.current.index + 1)
      } else {
        return
      }
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [session])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100dvh', background: '#000' }}>
      <div ref={area} style={{ position: 'relative', flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <div
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            width: width * scale,
            height: height * scale,
            transform: 'translate(-50%, -50%)',
          }}
        >
          <Stage session={session} scale={scale} guides={guides} />
        </div>
      </div>
      <Controls session={session} guides={guides} onGuides={onGuides} onCut={onCut} />
    </div>
  )
}

function UnknownScene({ params: { cut, scene } }: { params: Params }) {
  const ids = [...cutTimeline(cut).map(({ id }) => id), ...extraSceneIds]
  return (
    <div style={{ padding: space(4), fontFamily: font.sans, color: color.text.dark, ...type[22] }}>
      <p>
        The {cut} cut has no scene “{scene}”. It has:
      </p>
      <ul style={{ marginTop: space(2), fontFamily: font.mono }}>
        {ids.map((id) => (
          <li key={id}>
            <a href={`?cut=${cut}&scene=${id}`}>{id}</a>
          </li>
        ))}
      </ul>
    </div>
  )
}
