/*
 * What runs inside the page. Playwright sends these functions over as text, so they can't use anything from outside
 * themselves. README.md explains what they are for.
 */

/** Runs in every document first, while its timers are still the real ones. */
export function keepRealTime() {
  const still = new CSSStyleSheet()
  // The text cursor blinks on real time.
  still.replaceSync('* { caret-animation: manual !important; }')
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, still]

  // An iframe's window can outlive its first, empty document. Its timers aren't the real ones any more then.
  if (window.__render) return
  const { requestAnimationFrame, setTimeout, performance } = window
  const now = performance.now.bind(performance)
  window.__render = {
    now,
    /** Resolves after the browser has drawn: styles, layout, observers and the events of animations are done. */
    realFrame: () =>
      new Promise((resolve) => requestAnimationFrame.call(window, () => setTimeout.call(window, resolve))),
  }
}

/** Runs in every document after the fake clock is in place. */
export function takeOverMotion() {
  const { __render: render } = window
  if (render.tick) return

  // The fake clock runs animation frames every 16 ms, which isn't a whole number of times per video frame: the film
  // would stutter. These run once per video frame, after its timers.
  let nextId = 1
  let waiting = new Map()
  let running = new Map()
  window.requestAnimationFrame = (callback) => {
    waiting.set(nextId, callback)
    return nextId++
  }
  window.cancelAnimationFrame = (id) => {
    waiting.delete(id)
    running.delete(id)
  }
  render.tick = () => {
    running = waiting
    waiting = new Map()
    for (const callback of running.values()) {
      try {
        callback(window.performance.now())
      } catch (error) {
        window.reportError(error)
      }
    }
  }

  // Smooth scrolling runs on real time and can't be set to a moment, so scrolling jumps.
  for (const target of [window, window.Element.prototype]) {
    for (const name of ['scroll', 'scrollTo', 'scrollBy', 'scrollIntoView']) {
      const original = target[name]
      if (!original) continue
      target[name] = function (...args) {
        const [options] = args
        if (options && typeof options === 'object') args = [{ ...options, behavior: 'instant' }]
        return original.apply(this, args)
      }
    }
  }

  let observed = null
  let changed = false
  const observer = new MutationObserver(() => (changed = true))
  /** Whether the document has changed since the last call, or is still loading. */
  render.isBusy = () => {
    const { document } = window
    if (observed !== document) {
      observed = document
      observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
      changed = true
    }
    const busy = changed || document.readyState !== 'complete' || document.fonts.status === 'loading'
    changed = false
    return busy
  }

  /** When each animation was first seen, in video time. */
  const firstSeen = new WeakMap()
  /** Puts the CSS animations and transitions at a moment of the video. Returns whether one has ended just now. */
  render.holdAnimations = (time) => {
    let ended = false
    for (const animation of window.document.getAnimations()) {
      if (animation.playState === 'finished' || animation.timeline !== window.document.timeline) continue
      if (!firstSeen.has(animation)) firstSeen.set(animation, time)
      const elapsed = time - firstSeen.get(animation)
      if (elapsed < animation.effect.getComputedTiming().endTime) {
        animation.pause()
        animation.currentTime = elapsed
      } else {
        // Ends it for real, with the event that the app waits for to take a closed dialog away.
        animation.finish()
        ended = true
      }
    }
    return ended
  }
}

/**
 * Draws one video frame: runs the animation frames, waits until nothing changes any more, and puts the CSS animations
 * at `time`. Returns whether the film has no loading work pending.
 */
export async function drawFrame({ time, timeout }) {
  const { realFrame, now } = window.__render
  const deadline = now() + timeout

  /** The page's window and those of its iframes, from the outside in. */
  const windows = (top = window) => [top, ...Array.from({ length: top.length }, (_, i) => windows(top[i])).flat()]

  const settle = async () => {
    let quiet = 0
    while (quiet < 3) {
      if (now() > deadline) throw new Error('The page kept changing while the clock stood still')
      await realFrame()
      // Every one is asked: it forgets its changes when it answers. An iframe that has only just appeared can't yet.
      const busy = windows().map(({ __render }) => !__render?.isBusy || __render.isBusy())
      quiet = busy.includes(true) ? 0 : quiet + 1
    }
  }

  for (const { __render } of windows()) __render?.tick?.()
  do await settle()
  while (
    windows()
      .map(({ __render }) => __render.holdAnimations(time))
      .includes(true)
  )
  return Promise.race([window.__demo.idle().then(() => true), realFrame().then(() => false)])
}
