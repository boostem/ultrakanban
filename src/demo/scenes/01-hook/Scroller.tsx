import { useEffect } from 'react'
import { useFrameStore } from '../../frame/frame-store'
import { SCROLL_TO } from './shared'

/**
 * Scrolls the board sideways the moment the app has drawn it, while the scene is still loading (a scene is mounted a
 * second before it starts): the camera's first shot is measured on the board as it will be. It does it in the frame
 * store's own listener, which runs before React renders what the app drew, so that no render sees the board unscrolled.
 * It reads the store, which a scene doesn't usually need: no action can run before the scene's clock does.
 */
export function Scroller({ id }: { id: string }) {
  const store = useFrameStore(id)
  useEffect(() => {
    let done = false
    const scroll = () => {
      if (done || !store.app) return
      try {
        store.handle.scrollTo(SCROLL_TO)
        done = true
      } catch {
        // The board isn't drawn yet: it tries again at the app's next change.
      }
    }
    scroll()
    return store.subscribe(scroll)
  }, [store])
  return null
}
