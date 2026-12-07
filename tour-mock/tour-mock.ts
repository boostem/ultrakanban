// The changes tour (/changes) shows this whole app twice, the build before the audit and the build after it, each in
// an iframe at /changes-tour/<side>/. This file turns such a build into a showcase: every /api request is answered in
// the browser from recorded demo data (fixtures.json), live updates are switched off, storage is in memory, and the
// app runs under /changes-tour/<side>/ without ever reaching the real board's server or database.
//
// The iframe's URL says what to show: ?start=<path in the app>&profile=<names>&steps=<JSON>&theme=<light|dark>.
// Profiles (/changes-tour/profiles.json) change some answers, e.g. a board with Jev switched on. Steps click, hover
// and type to reach the state a change is about (see run below).

type Answer = { s?: number; b?: unknown; merge?: unknown; hang?: boolean; delay?: number }
type ProfileSet = Record<
  string,
  { both?: Record<string, Answer>; before?: Record<string, Answer>; after?: Record<string, Answer> }
>
type Step = Record<string, unknown>

const BASE = import.meta.env.BASE_URL.replace(/\/$/, '')
const SIDE: 'before' | 'after' = BASE.endsWith('before') ? 'before' : 'after'
const params = new URLSearchParams(location.search)

// Storage in memory, so nothing here changes the real app's settings (they share the origin).
class MemoryStorage {
  #items = new Map<string, string>()
  constructor(seed: Record<string, string>) {
    for (const [key, value] of Object.entries(seed)) this.#items.set(key, value)
  }
  get length() {
    return this.#items.size
  }
  key(index: number) {
    return [...this.#items.keys()][index] ?? null
  }
  getItem(key: string) {
    return this.#items.get(key) ?? null
  }
  setItem(key: string, value: string) {
    this.#items.set(key, String(value))
  }
  removeItem(key: string) {
    this.#items.delete(key)
  }
  clear() {
    this.#items.clear()
  }
}
const seed: Record<string, string> = { 'ultrakanban:actor': JSON.stringify('me') }
if (params.get('theme')) seed['ultrakanban:theme'] = JSON.stringify(params.get('theme'))
for (const [key, value] of Object.entries(JSON.parse(params.get('storage') ?? '{}') as Record<string, unknown>)) {
  seed[key] = JSON.stringify(value)
}
Object.defineProperty(window, 'localStorage', { configurable: true, value: new MemoryStorage(seed) })
Object.defineProperty(window, 'sessionStorage', { configurable: true, value: new MemoryStorage({}) })

// No live updates.
class NoEventSource {
  readyState = 1
  onopen: (() => void) | null = null
  onmessage: (() => void) | null = null
  onerror: (() => void) | null = null
  addEventListener() {}
  removeEventListener() {}
  close() {}
}
Object.defineProperty(window, 'EventSource', { configurable: true, value: NoEventSource })

// Both sides are on screen at once, and focus moves between them as their steps run or the owner clicks. To each side
// that looks like its focused element losing focus, which closes menus and selects (on the window's blur) and empty
// inline editors (on the element's). So focus leaving this side altogether is hidden from the app: a blur or focusout
// that doesn't say where focus went is held back a moment, and passed on only if focus is still in this side.
const passedOn = new WeakSet<Event>()
const keepFocusAcrossSides = (event: Event) => {
  if (event.target === window) return event.stopImmediatePropagation()
  if (passedOn.has(event) || (event as FocusEvent).relatedTarget) return
  event.stopImmediatePropagation()
  const target = event.target as EventTarget
  setTimeout(() => {
    if (!document.hasFocus()) return
    const again = new FocusEvent(event.type, { bubbles: event.bubbles, composed: true, relatedTarget: null })
    passedOn.add(again)
    target.dispatchEvent(again)
  }, 0)
}
window.addEventListener('blur', keepFocusAcrossSides, true)
window.addEventListener('focusout', keepFocusAcrossSides, true)

// Links to the app's own pages stay in this build.
document.addEventListener(
  'click',
  (event) => {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    if (!link || event.defaultPrevented) return
    const url = new URL(link.href, location.href)
    if (url.origin !== location.origin) return
    event.preventDefault()
    if (url.pathname.startsWith(`${BASE}/`) || url.pathname === BASE) return
    history.pushState(null, '', BASE + url.pathname + url.search + url.hash)
  },
  true,
)

// The app starts at the page the tour asked for.
const start = params.get('start') ?? '/'
history.replaceState(null, '', BASE + start)

const realFetch = window.fetch.bind(window)
let routes: Record<string, { s: number; b: unknown }> = {}
let patches: Record<string, Answer> = {}
const loaded = (async () => {
  const [fixtures, profiles] = await Promise.all([
    realFetch(`${BASE}/fixtures.json`).then((r) => r.json()),
    realFetch('/changes-tour/profiles.json').then(
      (r) => (r.ok ? r.json() : {}),
      () => ({}),
    ),
  ])
  routes = fixtures.routes
  for (const name of (params.get('profile') ?? '').split(',').filter(Boolean)) {
    const profile = (profiles as ProfileSet)[name]
    if (!profile) console.warn(`tour: no profile ${name}`)
    Object.assign(patches, profile?.both, profile?.[SIDE])
  }
})()

const clone = <T>(value: T): T => (value === undefined ? value : JSON.parse(JSON.stringify(value)))
const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)
function deepMerge(target: unknown, source: unknown): unknown {
  if (!isObject(target) || !isObject(source)) return clone(source)
  const out: Record<string, unknown> = { ...target }
  for (const [key, value] of Object.entries(source)) out[key] = deepMerge(target[key], value)
  return out
}
const globMatch = (pattern: string, key: string) =>
  new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/?]*')}$`).test(key)
const json = (status: number, body: unknown) =>
  new Response(status === 204 ? null : JSON.stringify(body ?? null), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

function findPatch(method: string, path: string, search: string) {
  const keys = [`${method} ${path}${search}`, `${method} ${path}`]
  for (const key of keys) if (patches[key]) return patches[key]
  for (const [pattern, answer] of Object.entries(patches))
    if (keys.some((key) => globMatch(pattern, key))) return answer
  return undefined
}
function findRoute(path: string, search: string) {
  return (
    routes[`GET ${path}${search}`] ??
    routes[`GET ${path}`] ??
    Object.entries(routes).find(([key]) => key.startsWith(`GET ${path}?`))?.[1]
  )
}

// Tickets and boards edited here: their changes show until the page reloads.
function ticketsById() {
  const tickets = new Map<string, Record<string, unknown>>()
  for (const [key, route] of Object.entries(routes)) {
    if (!/^GET \/api\/boards\/[^/?]+\?archived=true$/.test(key)) continue
    for (const ticket of (route.b as { tickets?: Record<string, unknown>[] }).tickets ?? [])
      tickets.set(ticket.id as string, ticket)
  }
  return tickets
}
function writeAnswer(method: string, path: string, body: unknown) {
  const ticket = /^\/api\/tickets\/([^/]+)$/.exec(path)
  if (ticket && method === 'PATCH') {
    const found = ticketsById().get(ticket[1])
    if (found) Object.assign(found, body, { version: ((found.version as number) ?? 0) + 1 })
    return json(200, found ?? body)
  }
  const board = /^\/api\/boards\/([^/]+)$/.exec(path)
  if (board && method === 'PATCH') {
    const detail = routes[`GET /api/boards/${board[1]}?archived=true`]?.b as { board?: Record<string, unknown> }
    if (detail?.board) Object.assign(detail.board, body)
    return json(200, detail?.board ?? body)
  }
  if (method === 'DELETE') return json(204, null)
  const same = findRoute(path, '')
  return json(200, same?.b ?? (isObject(body) ? body : {}))
}

async function answer(method: string, url: URL, init?: RequestInit) {
  await loaded
  const patch = findPatch(method, url.pathname, url.search)
  if (patch?.hang) return new Promise<Response>(() => {})
  await sleep(patch?.delay ?? 40)
  if (patch && patch.merge === undefined && ('s' in patch || 'b' in patch)) return json(patch.s ?? 200, clone(patch.b))
  if (method !== 'GET') {
    let body: unknown
    try {
      body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined
    } catch {
      body = undefined
    }
    return writeAnswer(method, url.pathname, body)
  }
  const route = findRoute(url.pathname, url.search)
  if (!route) return json(404, { error: { code: 'not_found', message: 'Not in the tour’s demo data' } })
  return json(route.s, patch?.merge !== undefined ? deepMerge(route.b, patch.merge) : clone(route.b))
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input), location.href)
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return realFetch(input, init)
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  return answer(method, url, init)
}

// Steps, run once the app has rendered: each waits up to 8 s for its target.
//   { "click": target }  { "hover": target }  { "focus": target }  { "type": [target, "text"] }
//   { "key": "Escape" } or { "key": ["?", target] }  { "wait": ms }  { "waitFor": target }  { "scroll": [target, px] }
// A target is a CSS selector, "text=Words" (the smallest visible element with that text), or "css :: words"
// (elements matching css whose text contains the words). Add " @n" to take the nth match (from 1).
const visible = (el: Element) => {
  const rect = el.getBoundingClientRect()
  return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden'
}
const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()
function find(target: string): Element | null {
  let nth = 1
  const at = / @(\d+)$/.exec(target)
  if (at) {
    nth = Number(at[1])
    target = target.slice(0, at.index)
  }
  let css = target
  let text: string | null = null
  if (target.startsWith('text=')) {
    css = '*'
    text = target.slice(5)
  } else if (target.includes(' :: ')) {
    ;[css, text] = target.split(' :: ')
  }
  const nodes = [...document.querySelectorAll(css)].filter(visible)
  if (text === null) return nodes[nth - 1] ?? null
  const exact = nodes.filter((el) => textOf(el) === text)
  const pool = exact.length ? exact : nodes.filter((el) => textOf(el).includes(text))
  const deepest = pool.filter((el) => !pool.some((other) => other !== el && el.contains(other)))
  const hit = deepest[nth - 1] ?? null
  return css === '*' && hit
    ? (hit.closest(
        'button,a,[role=button],[role=menuitem],[role=menuitemcheckbox],[role=tab],[role=option],[role=checkbox],[role=switch],[role=radio],label,summary,input',
      ) ?? hit)
    : hit
}
async function waitFor(target: string) {
  for (let waited = 0; waited < 8000; waited += 100) {
    const el = find(target)
    if (el) return el
    await sleep(100)
  }
  throw new Error(`tour step: nothing matches ${target}`)
}
const pointer = (type: string, el: Element, extra: PointerEventInit = {}) => {
  const rect = el.getBoundingClientRect()
  const init = {
    bubbles: true,
    cancelable: true,
    composed: true,
    clientX: rect.left + rect.width / 2,
    clientY: rect.top + rect.height / 2,
    button: 0,
    buttons: type.endsWith('down') ? 1 : 0,
    pointerId: 1,
    pointerType: 'mouse',
    isPrimary: true,
    ...extra,
  }
  el.dispatchEvent(type.startsWith('pointer') ? new PointerEvent(type, init) : new MouseEvent(type, init))
}
function key(name: string, el: Element) {
  const init = {
    key: name,
    code: name.length === 1 ? `Key${name.toUpperCase()}` : name,
    bubbles: true,
    cancelable: true,
  }
  el.dispatchEvent(new KeyboardEvent('keydown', init))
  el.dispatchEvent(new KeyboardEvent('keyup', init))
}
async function runStep(step: Step) {
  if ('wait' in step) return sleep(Number(step.wait))
  if ('waitFor' in step) return void (await waitFor(String(step.waitFor)))
  if ('key' in step) {
    const [name, target] = Array.isArray(step.key) ? step.key : [step.key]
    return key(String(name), target ? await waitFor(String(target)) : (document.activeElement ?? document.body))
  }
  if ('scroll' in step) {
    const [target, px] = step.scroll as [string, number]
    const el = await waitFor(target)
    if (typeof px === 'number') el.scrollTop = px
    else el.scrollIntoView({ block: 'center' })
    return
  }
  if ('type' in step) {
    const [target, text] = step.type as [string, string]
    const el = (await waitFor(target)) as HTMLElement
    el.focus()
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set
      setter?.call(el, el.value + text)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    } else document.execCommand('insertText', false, text)
    return
  }
  if ('focus' in step)
    return ((await waitFor(String(step.focus))) as HTMLElement).focus({ focusVisible: true } as FocusOptions)
  if ('hover' in step) {
    const el = await waitFor(String(step.hover))
    for (const type of ['pointerover', 'pointerenter', 'mouseover', 'mouseenter', 'pointermove', 'mousemove'])
      pointer(type, el)
    return
  }
  if ('click' in step) {
    const el = (await waitFor(String(step.click))) as HTMLElement
    el.scrollIntoView({ block: 'nearest' })
    // No focus() here: a menu that opened on pointerdown closes again when focus moves back to its trigger.
    for (const type of ['pointerover', 'pointerenter', 'pointerdown', 'mousedown', 'pointerup', 'mouseup'])
      pointer(type, el)
    el.click()
    return
  }
  console.warn('tour: unknown step', step)
}
async function run(steps: Step[]) {
  for (const step of steps) {
    await runStep(step)
    await sleep(120)
  }
}

export const tourReady = loaded
// Once rendered: run the steps, then tell the tour this side is ready (or what went wrong).
export function afterRender() {
  const steps = JSON.parse(params.get('steps') ?? '[]') as Step[]
  void (async () => {
    let error: string | null = null
    try {
      await waitFor('#root > *')
      await sleep(400)
      await run(steps)
      await sleep(250)
    } catch (e) {
      error = (e as Error).message
      console.warn(error)
    }
    Object.assign(window, { __tourDone: { error } })
    parent.postMessage({ tourFrame: SIDE, ready: true, error }, location.origin)
  })()
}
Object.assign(window, { __tour: { run, find } })
