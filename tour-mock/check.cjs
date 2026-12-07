// node tour-mock/check.cjs <scenarios/<key>.json> <pr> <out dir>
// Loads each view of one tour item on both sides, the way the tour page does, screenshots each side, and reports
// failed steps, page errors and any request that reached /api (there should be none). Before that it merges every
// scenarios/profiles-*.json into the served /changes-tour/profiles.json.
const { chromium } = require('/home/boostem/Projects/GoT/node_modules/playwright')
const fs = require('fs'),
  path = require('path')
const ROOT = path.join(__dirname, '..'),
  BASE = 'http://127.0.0.1:4420'
const SIZES = { desktop: [1280, 800], wide: [1920, 1000], phone: [390, 844] }
const [file, pr, out] = process.argv.slice(2)
const profiles = {}
for (const f of fs.readdirSync(path.join(ROOT, 'scenarios')).filter((f) => /^profiles-.*\.json$/.test(f)))
  Object.assign(profiles, JSON.parse(fs.readFileSync(path.join(ROOT, 'scenarios', f), 'utf8')))
for (const dir of ['public', 'dist']) {
  const target = path.join(ROOT, dir, 'changes-tour', 'profiles.json')
  fs.writeFileSync(target + '.tmp', JSON.stringify(profiles))
  fs.renameSync(target + '.tmp', target)
}
const item = JSON.parse(fs.readFileSync(file, 'utf8')).find((x) => String(x.pr) === String(pr))
if (!item) throw new Error(`no item ${pr} in ${file}`)
function src(side, view) {
  const own = view[side] ?? {}
  const params = new URLSearchParams({ start: own.start ?? view.start ?? '/', theme: view.theme ?? 'dark' })
  const profile = [view.profile, own.profile].filter(Boolean).join(',')
  if (profile) params.set('profile', profile)
  const steps = own.steps ?? view.steps
  if (steps?.length) params.set('steps', JSON.stringify(steps))
  const storage = { ...view.storage, ...own.storage }
  if (Object.keys(storage).length) params.set('storage', JSON.stringify(storage))
  return `${BASE}/changes-tour/${side}/index.html?${params}`
}
;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch()
  for (const [i, view] of item.views.entries()) {
    const [width, height] = SIZES[view.viewport ?? 'desktop']
    for (const side of ['before', 'after']) {
      const page = await browser.newPage({ viewport: { width, height } })
      const problems = []
      page.on('pageerror', (e) => problems.push('pageerror: ' + e.message))
      page.on('console', (m) => m.type() === 'error' && problems.push('console: ' + m.text().slice(0, 200)))
      page.on('request', (r) => {
        const u = new URL(r.url())
        if (u.pathname.startsWith('/api/')) problems.push('REACHED SERVER: ' + r.method() + ' ' + u.pathname)
      })
      await page.goto(src(side, view))
      const done = await page
        .waitForFunction(() => window.__tourDone, null, { timeout: 30000 })
        .then((h) => h.jsonValue())
        .catch(() => ({ error: 'never finished (30 s)' }))
      await page.waitForTimeout(view.settle ?? 600)
      const shot = path.join(out, `${pr}-v${i + 1}-${side}.png`)
      await page.screenshot({ path: shot })
      console.log(
        `${pr} view ${i + 1} (${view.label ?? ''}) ${side}: ${done.error ? 'STEP FAILED: ' + done.error : 'ok'}${problems.length ? ' | ' + problems.slice(0, 4).join(' | ') : ''} -> ${shot}`,
      )
      await page.close()
    }
  }
  await browser.close()
})()
