import assert from 'node:assert/strict'
import { beforeEach, describe, test } from 'node:test'
import type {
  ApiErrorBody,
  BoardDetail,
  BoardSummary,
  RunRecord,
  Skill,
  SkillDetail,
  SkillSearch,
  SkillSettings,
  SkillSummary,
  Ticket,
  TicketSkill,
} from '../shared/domain.ts'
import { RUN_RECORDS_KEPT } from '../shared/domain.ts'
import { sql } from './db.ts'
import { subscribe } from './events.ts'
import { decideSkill, type SkillFacts, usable } from './store/skills.ts'
import { addTicket, boardId, call as callAs, useBoard as switchBoard } from './test-app.ts'

const LOOP = 'claude-loop'
const PERSON = 'me'
const AGENTS = ['claude', 'claude-loop', 'claude/opus/high', 'codex/gpt-5/high', 'agent-supervisor']

const finding = { id: 'F1', category: 'exfiltration', pattern: 'curl', severity: 'HIGH', file: 'a.sh', line: 3 }

const scan = (overrides: Record<string, unknown> = {}) => ({
  verdict: 'SAFE',
  score: 4,
  severity: 'LOW',
  scanner: 'skillspector 2.14.0',
  llm: false,
  complete: true,
  error: null,
  scannedAt: '2027-01-01T10:00:00.000Z',
  findings: [],
  ...overrides,
})

const result = (overrides: Record<string, unknown> = {}) => ({
  ref: 'abc123',
  contentHash: 'hash-1',
  name: 'Postgres',
  description: 'Writes good SQL',
  skillMd: '# Postgres',
  files: [{ path: 'SKILL.md', size: 10, executable: false }],
  scan: scan(),
  ...overrides,
})

const report = (overrides: Record<string, unknown> = {}) => ({
  source: 'acme/skills',
  skillId: 'postgres',
  installs: 1200,
  ...result(overrides),
  ...overrides,
})

const call = <T>(method: string, path: string, body?: unknown, actor = LOOP) => callAs<T>(method, path, body, actor)
const add = async (overrides: Record<string, unknown> = {}) =>
  (await call<SkillDetail>('POST', '/skills', report(overrides))).body
const patch = (id: string, body: unknown, actor = PERSON) => call<SkillDetail>('PATCH', `/skills/${id}`, body, actor)
const link = (ticketId: string, skill: string) => call<TicketSkill>('POST', `/tickets/${ticketId}/skills`, { skill })
const ticketSkills = async (ticketId: string, query = '') =>
  (await call<TicketSkill[]>('GET', `/tickets/${ticketId}/skills${query}`)).body
const findSkills = (on: boolean, id = boardId) =>
  call<BoardSummary>('PATCH', `/boards/${id}`, { agentFindSkills: on }, PERSON)
const errorCode = (body: unknown) => (body as ApiErrorBody).error.code

/** Another board with a ticket. */
async function otherBoard(name = 'Other') {
  const own = boardId
  const { body: board } = await call<BoardSummary>('POST', '/boards', { name, columns: ['Todo'] })
  switchBoard(board.id)
  const ticket = await addTicket({ title: 'Theirs' })
  switchBoard(own)
  return { board, ticket }
}

/** The boards `fn` published a change of. */
async function changed(fn: () => Promise<unknown>) {
  const boards: string[] = []
  const stop = subscribe((event) => void boards.push(event.boardId))
  await fn()
  stop()
  return boards.sort()
}

// The library is the installation's, so unlike the tests' boards it has to be emptied.
beforeEach(() => void sql.run('DELETE FROM skills'))

describe('the "find skills" setting', () => {
  test('is off on a new board, and in the compact board', async () => {
    const read = async () => (await call<BoardDetail>('GET', `/boards/${boardId}?compact=true`)).body.board
    assert.equal((await read()).agentFindSkills, false)
    assert.equal((await findSkills(true)).body.agentFindSkills, true)
    assert.equal((await read()).agentFindSkills, true)
    assert.equal((await call('PATCH', `/boards/${boardId}`, { agentFindSkills: 'auto' }, PERSON)).status, 400)
  })

  test('is only turned on by a person', async () => {
    for (const agent of AGENTS) {
      assert.equal((await call('PATCH', `/boards/${boardId}`, { agentFindSkills: true }, agent)).status, 403, agent)
      assert.equal((await call('POST', '/boards', { name: 'New', agentFindSkills: true }, agent)).status, 403, agent)
    }
    assert.equal((await call('PATCH', `/boards/${boardId}`, { agentFindSkills: false })).status, 200)
  })
})

describe('decideSkill', () => {
  const SAFE = { verdict: 'SAFE', complete: true } as const
  const CAUTION = { verdict: 'CAUTION', complete: true } as const
  const BLOCK = { verdict: 'DO_NOT_INSTALL', complete: true } as const
  const allowed = { by: 'me', contentHash: 'a' }
  const rows: [string, Partial<SkillFacts>, string, string | null][] = [
    ['a complete SAFE scan is active', { scan: SAFE }, 'active', null],
    ['an incomplete SAFE scan is held', { scan: { ...SAFE, complete: false } }, 'held', null],
    ['CAUTION is held', { scan: CAUTION }, 'held', null],
    ['an incomplete CAUTION is held', { scan: { ...CAUTION, complete: false } }, 'held', null],
    ['DO_NOT_INSTALL is blocked', { scan: BLOCK }, 'blocked', null],
    ['an incomplete DO_NOT_INSTALL is blocked', { scan: { ...BLOCK, complete: false } }, 'blocked', null],
    ['no scan yet is requested', { scan: null }, 'requested', null],
    ['a person overrides held', { scan: CAUTION, allowed }, 'active', 'me'],
    ['nobody overrides blocked', { scan: BLOCK, allowed }, 'blocked', null],
    ['disabled stays so after a SAFE scan', { scan: SAFE, disabled: true }, 'disabled', null],
    ['disabled stays so when allowed', { scan: CAUTION, disabled: true, allowed }, 'disabled', 'me'],
    ['disabled stays so without a scan', { scan: null, disabled: true }, 'disabled', null],
    ['blocked wins over disabled', { scan: BLOCK, disabled: true }, 'blocked', null],
    ['new content drops the override', { scan: CAUTION, contentHash: 'b', allowed }, 'held', null],
    ['new content that is SAFE is active by itself', { scan: SAFE, contentHash: 'b', allowed }, 'active', null],
  ]
  for (const [name, facts, status, allowedBy] of rows) {
    test(name, () => {
      const decided = decideSkill({ scan: null, contentHash: 'a', disabled: false, allowed: null, ...facts })
      assert.deepEqual(decided, { status, allowedBy })
    })
  }
})

describe('usable', () => {
  test('needs the link, an active skill and the board setting', async () => {
    const skill = await add()
    const ticket = await addTicket({ title: 'A' })
    await findSkills(true)
    assert.equal(usable(ticket.id, skill.id), false, 'not linked')
    await link(ticket.id, skill.id)
    assert.equal(usable(ticket.id, skill.id), true, 'all three')
    await findSkills(false)
    assert.equal(usable(ticket.id, skill.id), false, 'setting off')
    await findSkills(true)
    await patch(skill.id, { enabled: false })
    assert.equal(usable(ticket.id, skill.id), false, 'not active')
  })
})

describe('reporting a scanned skill', () => {
  test('records it, decides its status and links the ticket', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { status, body } = await call<SkillDetail>(
      'POST',
      '/skills',
      report({ ticketId: ticket.id, query: 'postgres', status: 'held', allowedBy: 'me' }),
    )
    assert.equal(status, 201)
    const { id, createdAt, updatedAt, checkedAt, ...rest } = body
    assert.ok(id && createdAt && updatedAt && checkedAt)
    assert.deepEqual(rest, {
      ...result(),
      source: 'acme/skills',
      skillId: 'postgres',
      installs: 1200,
      status: 'active',
      allowedBy: null,
      addedBy: LOOP,
      error: null,
      rescanRequestedAt: null,
      remoteHead: 'abc123',
      updateRequestedAt: null,
      replacedAt: null,
      skippedUpdate: null,
      tickets: [{ id: ticket.id, number: ticket.number, title: 'A', board: { id: boardId, name: 'Test' } }],
    })
    assert.deepEqual((await call('GET', `/skills/${id}`)).body, body)
    const [linked] = await ticketSkills(ticket.id)
    assert.deepEqual([linked.id, linked.query, linked.origin, linked.usable], [id, 'postgres', 'ticket', false])
  })

  test('links no ticket to a skill that is not active', async () => {
    const ticket = await addTicket({ title: 'A' })
    const held = await add({ ticketId: ticket.id, scan: scan({ verdict: 'CAUTION' }) })
    const blocked = await add({ skillId: 'bad', ticketId: ticket.id, scan: scan({ verdict: 'DO_NOT_INSTALL' }) })
    assert.deepEqual([held.status, blocked.status], ['held', 'blocked'])
    assert.deepEqual(await ticketSkills(ticket.id), [])
  })

  test('keeps one record of a skill, which is usable for another board with no second approval', async () => {
    const mine = await addTicket({ title: 'Mine' })
    const { board, ticket } = await otherBoard()
    await findSkills(true)
    await findSkills(true, board.id)
    const first = await add({ ticketId: mine.id })
    const again = await call<SkillDetail>(
      'POST',
      '/skills',
      report({
        source: 'Acme/Skills',
        contentHash: 'hash-2',
        scan: scan({ verdict: 'CAUTION' }),
        ticketId: ticket.id,
        query: 'sql',
      }),
    )
    assert.equal(again.status, 200)
    const { tickets, ...record } = again.body
    const { tickets: _tickets, ...before } = first
    assert.deepEqual(record, before, 'the record is left as it is')
    assert.deepEqual(
      tickets.map(({ title }) => title),
      ['Theirs', 'Mine'],
    )
    assert.equal((await call<Skill[]>('GET', '/skills')).body.length, 1)
    const [shared] = await ticketSkills(ticket.id, '?usable=true')
    assert.deepEqual([shared.id, shared.query, shared.usable], [first.id, 'sql', true])
  })

  test('cuts the findings', async () => {
    const findings = Array.from({ length: 60 }, () => ({ ...finding, finding: 'x'.repeat(400) }))
    const skill = await add({ scan: scan({ verdict: 'CAUTION', findings }) })
    assert.equal(skill.scan?.findings.length, 50)
    assert.ok(skill.scan?.findings.every((entry) => entry.finding.length === 300))
  })

  test('turns down a bad report', async () => {
    for (const bad of [
      { source: 'acme' },
      { source: '../skills' },
      { source: 'acme/..' },
      { skillId: '../x' },
      { scan: undefined },
      { scan: scan({ verdict: 'FINE' }) },
      { scan: scan({ score: 101 }) },
      { scan: scan({ complete: undefined }) },
      { contentHash: '' },
    ]) {
      assert.equal((await call('POST', '/skills', report(bad))).status, 400, JSON.stringify(bad))
    }
    assert.equal((await call('POST', '/skills', report({ ticketId: 'nope' }))).status, 404)
    assert.deepEqual((await call('GET', '/skills')).body, [], 'nothing was recorded')
  })
})

describe('adding a skill by hand', () => {
  const byHand = { source: 'acme/skills', skillId: 'postgres' }

  test('asks for one the library has not, once', async () => {
    const first = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    assert.deepEqual([first.status, first.body.status, first.body.addedBy], [201, 'requested', PERSON])
    assert.deepEqual([first.body.scan, first.body.ref, first.body.files], [null, null, []])
    const second = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    assert.deepEqual([second.status, second.body], [200, first.body])
    assert.equal((await call('POST', '/skills', {}, PERSON)).status, 400)
  })

  test('the loop then reports what came of it', async () => {
    const { body: skill } = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    const failed = (await patch(skill.id, { error: 'No such skill' }, LOOP)).body
    assert.deepEqual([failed.status, failed.error], ['requested', 'No such skill'])
    const scanned = (await patch(skill.id, result(), LOOP)).body
    assert.deepEqual([scanned.status, scanned.error, scanned.name], ['active', null, 'Postgres'])
    const failedAgain = await patch(skill.id, { error: 'No such skill' }, LOOP)
    assert.deepEqual([failedAgain.status, errorCode(failedAgain.body)], [409, 'no_scan_requested'])
  })

  test('asking again for one that could not be fetched has the loop try again', async () => {
    const { body: skill } = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    await patch(skill.id, { error: 'No such skill' }, LOOP)
    const again = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    assert.deepEqual([again.status, again.body.id], [200, skill.id])
    assert.deepEqual([again.body.status, again.body.error], ['requested', null])
    assert.equal((await call<SkillDetail>('GET', `/skills/${skill.id}`)).body.error, null)
  })

  test('asking again for one the library has scanned keeps its error', async () => {
    const skill = await add()
    await patch(skill.id, { rescan: true })
    await patch(skill.id, { error: 'Offline' }, LOOP)
    const again = await call<SkillDetail>('POST', '/skills', { source: skill.source, skillId: skill.skillId }, PERSON)
    assert.deepEqual([again.status, again.body.error], [200, 'Offline'])
  })

  test('a scan of an active skill decides it again, one of a skill that is not in use is refused', async () => {
    const skill = await add()
    const ticket = await addTicket({ title: 'Query' })
    await findSkills(true)
    await link(ticket.id, skill.id)
    assert.equal((await ticketSkills(ticket.id, '?usable=true')).length, 1)
    const held = (await patch(skill.id, result({ scan: scan({ verdict: 'CAUTION' }) }), LOOP)).body
    assert.deepEqual([held.status, held.scan?.verdict], ['held', 'CAUTION'])
    assert.equal((await ticketSkills(ticket.id, '?usable=true')).length, 0)
    const unasked = await patch(skill.id, result(), LOOP)
    assert.deepEqual([unasked.status, errorCode(unasked.body)], [409, 'no_scan_requested'])
  })

  test('another content of an active skill is no longer the one a person allowed', async () => {
    const caution = scan({ verdict: 'CAUTION' })
    const skill = await add({ scan: caution })
    assert.equal((await patch(skill.id, { allow: true })).body.status, 'active')
    const same = (await patch(skill.id, result({ scan: caution }), LOOP)).body
    assert.deepEqual([same.status, same.allowedBy], ['active', PERSON])
    const other = (await patch(skill.id, result({ scan: caution, contentHash: 'hash-2' }), LOOP)).body
    assert.deepEqual([other.status, other.allowedBy], ['held', null])
  })

  test('one turned off before it was fetched is requested again once on', async () => {
    const { body: skill } = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    assert.equal((await patch(skill.id, { enabled: false })).body.status, 'disabled')
    assert.equal((await patch(skill.id, { enabled: true })).body.status, 'requested')
  })
})

describe('changing a skill', () => {
  const caution = { scan: scan({ verdict: 'CAUTION', findings: [{ ...finding, finding: 'Sends data' }] }) }

  test('off stays off through a rescan, until a person turns it on', async () => {
    const { id } = await add()
    assert.equal((await patch(id, { enabled: false })).body.status, 'disabled')
    assert.ok((await patch(id, { rescan: true })).body.rescanRequestedAt)
    const rescanned = (await patch(id, result(), LOOP)).body
    assert.deepEqual([rescanned.status, rescanned.rescanRequestedAt], ['disabled', null])
    await patch(id, { rescan: true })
    const bad = { scan: scan({ verdict: 'DO_NOT_INSTALL' }) }
    assert.equal((await patch(id, result(bad), LOOP)).body.status, 'blocked')
    await patch(id, { rescan: true })
    assert.equal((await patch(id, result(), LOOP)).body.status, 'disabled', 'off outlives a blocking scan')
    assert.equal((await patch(id, { enabled: true })).body.status, 'active')
  })

  test('"Use anyway" makes a held skill active until its content changes', async () => {
    const { id } = await add(caution)
    const allowed = (await patch(id, { allow: true })).body
    assert.deepEqual([allowed.status, allowed.allowedBy], ['active', PERSON])
    await patch(id, { enabled: false })
    assert.equal((await patch(id, { enabled: true })).body.status, 'active', 'decided with allowedBy')
    await patch(id, { rescan: true })
    assert.equal((await patch(id, result(caution), LOOP)).body.status, 'active', 'the same content')
    await patch(id, { rescan: true })
    const changed = (await patch(id, result({ ...caution, contentHash: 'hash-2' }), LOOP)).body
    assert.deepEqual([changed.status, changed.allowedBy, changed.contentHash], ['held', null, 'hash-2'])
  })

  test('nobody can allow a blocked skill, or one that is not held', async () => {
    const blocked = await add({ scan: scan({ verdict: 'DO_NOT_INSTALL' }) })
    const active = await add({ skillId: 'other' })
    for (const { id } of [blocked, active]) {
      const { status, body } = await patch(id, { allow: true })
      assert.deepEqual([status, errorCode(body)], [409, 'skill_not_held'])
    }
    assert.equal((await patch(blocked.id, { allow: true }, LOOP)).status, 403)
    assert.equal((await patch(blocked.id, { enabled: true })).body.status, 'blocked')
  })

  test('a failed rescan keeps the status and says why', async () => {
    const { id } = await add()
    await patch(id, { rescan: true })
    const failed = (await patch(id, { error: 'GitHub is down' }, LOOP)).body
    assert.deepEqual(
      [failed.status, failed.error, failed.rescanRequestedAt, failed.contentHash],
      ['active', 'GitHub is down', null, 'hash-1'],
    )
    assert.equal((await patch(id, { rescan: true })).body.error, null)
  })

  test('takes one change at a time', async () => {
    const { id } = await add()
    for (const bad of [{ enabled: true, rescan: true }, { allow: false }, { rescan: false }, { enabled: 1 }, {}]) {
      assert.equal((await patch(id, bad)).status, 400, JSON.stringify(bad))
    }
    assert.equal((await patch('nope', { enabled: true })).status, 404)
  })

  test('is a person’s alone: an agent gets 403', async () => {
    await call('PATCH', `/boards/${boardId}`, { agentName: 'bot' }, PERSON)
    const { id } = await add(caution)
    for (const agent of [...AGENTS, 'bot', 'bot-loop']) {
      for (const change of [
        { enabled: false },
        { enabled: true },
        { allow: true },
        { rescan: true },
        { checkUpdate: true },
      ]) {
        const { status, body } = await patch(id, change, agent)
        assert.deepEqual([status, errorCode(body)], [403, 'person_only'], `${agent} ${JSON.stringify(change)}`)
      }
      assert.equal((await call('DELETE', `/skills/${id}`, undefined, agent)).status, 403, agent)
      const byHand = { source: 'acme/skills', skillId: 'new' }
      assert.equal((await call('POST', '/skills', byHand, agent)).status, 403, agent)
    }
    const { body: after } = await call<Skill[]>('GET', '/skills')
    assert.deepEqual(
      after.map(({ status, rescanRequestedAt }) => [status, rescanRequestedAt]),
      [['held', null]],
    )
  })
})

describe('the settings', () => {
  const settings = (method: string, body?: unknown, actor = PERSON) =>
    call<SkillSettings>(method, '/skills/settings', body, actor)

  test('have the deep scan on until a person turns it off', async () => {
    assert.deepEqual((await settings('GET')).body, { deepScan: true })
    const off = await settings('PUT', { deepScan: false })
    assert.deepEqual([off.status, off.body], [200, { deepScan: false }])
    assert.deepEqual((await settings('GET', undefined, LOOP)).body, { deepScan: false })
    assert.deepEqual((await settings('PUT', { deepScan: true })).body, { deepScan: true })
  })

  test('are a person’s alone: an agent gets 403', async () => {
    for (const agent of AGENTS) {
      const { status, body } = await settings('PUT', { deepScan: false }, agent)
      assert.deepEqual([status, errorCode(body)], [403, 'person_only'])
    }
    assert.deepEqual((await settings('GET')).body, { deepScan: true })
  })

  test('turn down anything else', async () => {
    for (const body of [{}, { deepScan: 'no' }, { deepScan: false, other: 1 }]) {
      assert.equal((await settings('PUT', body)).status, 400)
    }
    assert.deepEqual((await settings('GET')).body, { deepScan: true })
  })
})

describe('a deep scan that did not finish', () => {
  const error = 'Claude didn’t finish reading it'
  const unfinished = { scan: scan({ complete: false, error }) }

  test('holds the skill, with the reason, until a later scan', async () => {
    const skill = await add(unfinished)
    assert.deepEqual([skill.status, skill.scan?.llm, skill.scan?.error], ['held', false, error])
    // The loop tries it again by itself, and may fail again.
    assert.equal((await patch(skill.id, result(unfinished), LOOP)).body.status, 'held')
    const { status, body } = await patch(skill.id, result({ scan: scan({ llm: true }) }), LOOP)
    assert.deepEqual([status, body.status, body.scan?.llm, body.scan?.error], [200, 'active', true, null])
  })

  test('takes a skill out of use', async () => {
    const skill = await add()
    assert.equal(skill.status, 'active')
    assert.equal((await patch(skill.id, result(unfinished), LOOP)).body.status, 'held')
  })

  test('is the only reason to scan a held skill unasked', async () => {
    const skill = await add({ scan: scan({ verdict: 'CAUTION' }) })
    assert.equal(errorCode((await patch(skill.id, result(), LOOP)).body), 'no_scan_requested')
  })
})

describe('keeping a skill current', () => {
  const caution = { scan: scan({ verdict: 'CAUTION' }) }
  /** As if it was last checked more than a day ago. */
  const due = (id: string) => sql.run("UPDATE skills SET checked_at = '2026-12-01T00:00:00.000Z' WHERE id = ?", id)
  const addDue = async (overrides: Record<string, unknown> = {}) => {
    const skill = await add(overrides)
    due(skill.id)
    return skill
  }
  const newer = (overrides: Record<string, unknown> = {}) => ({
    ...result({ ref: 'def456', contentHash: 'hash-2', name: 'Postgres 2', ...overrides }),
    remoteHead: 'head-2',
  })
  const skipped = (overrides: Record<string, unknown> = {}) => ({
    remoteHead: 'head-2',
    skippedUpdate: {
      ref: 'def456',
      contentHash: 'hash-2',
      verdict: 'CAUTION',
      score: 40,
      complete: true,
      scannedAt: '2027-01-02T10:00:00.000Z',
      findings: [{ ...finding, finding: 'x'.repeat(400) }],
      ...overrides,
    },
  })

  test('a skill just fetched is current', async () => {
    const found = await add()
    const { body: asked } = await call<SkillDetail>('POST', '/skills', { source: 'acme/skills', skillId: 'b' }, PERSON)
    assert.deepEqual([asked.remoteHead, asked.checkedAt], [null, null])
    const fetched = (await patch(asked.id, result(), LOOP)).body
    for (const skill of [found, fetched]) {
      assert.equal(skill.remoteHead, 'abc123')
      assert.ok(skill.checkedAt)
      assert.deepEqual([skill.updateRequestedAt, skill.replacedAt, skill.skippedUpdate], [null, null, null])
    }
    await patch(found.id, { rescan: true })
    due(found.id)
    const rescanned = (await patch(found.id, result({ ref: 'older' }), LOOP)).body
    assert.deepEqual(
      [rescanned.remoteHead, rescanned.checkedAt],
      ['abc123', '2026-12-01T00:00:00.000Z'],
      'a rescan is no check',
    )
  })

  test('a person asks for a check, at most once a day unless it failed', async () => {
    const { id } = await add()
    const early = await patch(id, { checkUpdate: true })
    assert.deepEqual([early.status, errorCode(early.body)], [409, 'checked_recently'])
    due(id)
    assert.ok((await patch(id, { checkUpdate: true })).body.updateRequestedAt)
    const failed = (await patch(id, { checked: { error: 'Offline' } }, LOOP)).body
    assert.deepEqual(
      [failed.status, failed.error, failed.updateRequestedAt, failed.remoteHead],
      ['active', 'Offline', null, 'abc123'],
    )
    assert.equal((await patch(id, { checkUpdate: true })).status, 200, 'asked again after a failure')
    const checked = (await patch(id, { checked: { remoteHead: 'head-2' } }, LOOP)).body
    assert.deepEqual(
      [checked.error, checked.updateRequestedAt, checked.remoteHead, checked.ref, checked.replacedAt],
      [null, null, 'head-2', 'abc123', null],
    )
    assert.ok(checked.checkedAt! > '2027')
  })

  test('adding one the library has asks for a check too, when it is due', async () => {
    const { id } = await add()
    const again = () =>
      call<SkillDetail>('POST', '/skills', { source: 'acme/skills', skillId: 'postgres' }, PERSON).then(
        ({ body }) => body.updateRequestedAt,
      )
    assert.equal(await again(), null)
    due(id)
    const asked = await again()
    assert.ok(asked)
    assert.equal(await again(), asked, 'asked once')
  })

  test('a newer version that scans SAFE replaces the skill', async () => {
    const { id } = await addDue()
    await patch(id, skipped(), LOOP)
    const { status, body } = await patch(id, newer(), LOOP)
    assert.equal(status, 200)
    assert.deepEqual(
      [body.status, body.ref, body.contentHash, body.name, body.remoteHead, body.skippedUpdate],
      ['active', 'def456', 'hash-2', 'Postgres 2', 'head-2', null],
    )
    assert.ok(body.replacedAt)
  })

  test('only a complete SAFE one does', async () => {
    const { id } = await addDue()
    for (const bad of [caution, { scan: scan({ complete: false }) }, { scan: scan({ verdict: 'DO_NOT_INSTALL' }) }]) {
      const { status, body } = await patch(id, newer(bad), LOOP)
      assert.deepEqual([status, errorCode(body)], [409, 'update_not_safe'])
    }
    const { body } = await call<SkillDetail>('GET', `/skills/${id}`)
    assert.deepEqual([body.status, body.contentHash, body.replacedAt], ['active', 'hash-1', null])
  })

  test('the status is decided again: held becomes active, off stays off, and an override is dropped', async () => {
    const held = await addDue(caution)
    assert.equal(held.status, 'held')
    assert.equal((await patch(held.id, newer(), LOOP)).body.status, 'active')
    const off = await addDue({ skillId: 'off' })
    await patch(off.id, { enabled: false })
    const replaced = (await patch(off.id, newer(), LOOP)).body
    assert.deepEqual([replaced.status, replaced.contentHash], ['disabled', 'hash-2'])
    assert.equal((await patch(off.id, { enabled: true })).body.status, 'active')
    const allowed = await addDue({ ...caution, skillId: 'allowed' })
    await patch(allowed.id, { allow: true })
    const { body } = await patch(allowed.id, newer(), LOOP)
    assert.deepEqual([body.status, body.allowedBy], ['active', null])
  })

  test('one that is not taken is noted beside the skill, which stays as it is', async () => {
    const { id } = await addDue()
    const { body } = await patch(id, skipped(), LOOP)
    assert.deepEqual(
      [body.status, body.ref, body.contentHash, body.remoteHead],
      ['active', 'abc123', 'hash-1', 'head-2'],
    )
    assert.equal(body.scan?.verdict, 'SAFE')
    assert.deepEqual([body.skippedUpdate?.verdict, body.skippedUpdate?.ref], ['CAUTION', 'def456'])
    assert.equal(body.skippedUpdate?.findings[0].finding.length, 300)
    const [listed] = (await call<SkillSummary[]>('GET', '/skills')).body
    assert.deepEqual(listed.skippedUpdate?.findingCounts, { HIGH: 1 })
    assert.equal('findings' in listed.skippedUpdate!, false)
    const unchanged = (await patch(id, { checked: { remoteHead: 'head-2' } }, LOOP)).body
    assert.ok(unchanged.skippedUpdate, 'still the newest version')
    const reverted = (await patch(id, { checked: { remoteHead: 'head-3' } }, LOOP)).body
    assert.equal(reverted.skippedUpdate, null, 'the library has the newest version again')
  })

  test('is not for a skill that is blocked or was never fetched', async () => {
    const blocked = await addDue({ scan: scan({ verdict: 'DO_NOT_INSTALL' }) })
    const byHand = { source: 'acme/skills', skillId: 'new' }
    const { body: requested } = await call<SkillDetail>('POST', '/skills', byHand, PERSON)
    for (const { id } of [blocked, requested]) {
      const attempts = [
        await patch(id, { checkUpdate: true }),
        await patch(id, newer(), LOOP),
        await patch(id, { checked: { remoteHead: 'x' } }, LOOP),
      ]
      for (const { status, body } of attempts) {
        assert.deepEqual([status, errorCode(body)], [409, 'skill_not_checkable'])
      }
    }
    const again = { source: 'acme/skills', skillId: 'postgres' }
    assert.equal((await call<SkillDetail>('POST', '/skills', again, PERSON)).body.updateRequestedAt, null)
  })

  test('turns down a bad report', async () => {
    const { id } = await addDue()
    const bad = [
      { checked: {} },
      { checked: { remoteHead: '' } },
      { checked: { remoteHead: 'a', error: 'b' } },
      { skippedUpdate: skipped().skippedUpdate },
      { ...skipped(), skippedUpdate: {} },
      { remoteHead: 'a' },
    ]
    for (const body of bad) assert.equal((await patch(id, body, LOOP)).status, 400, JSON.stringify(body))
  })
})

describe('the library', () => {
  test('lists skills with their boards, tickets and findings counted', async () => {
    const mine = await addTicket({ title: 'Mine' })
    const second = await addTicket({ title: 'Second' })
    const { board, ticket } = await otherBoard()
    const shared = await add({ ticketId: mine.id })
    await link(second.id, shared.id)
    await link(ticket.id, shared.id)
    const low = { ...finding, severity: 'LOW', finding: 'b' }
    const findings = [{ ...finding, finding: 'a' }, low, low]
    const held = await add({ skillId: 'held', scan: scan({ verdict: 'CAUTION', findings }) })

    const list = async (query = '') => (await call<SkillSummary[]>('GET', `/skills${query}`)).body
    const [first, last] = await list()
    assert.deepEqual([first.id, last.id], [held.id, shared.id], 'newest first')
    assert.deepEqual(first.scan?.findingCounts, { HIGH: 1, LOW: 2 })
    assert.equal('findings' in first.scan!, false)
    assert.equal('skillMd' in first, false)
    assert.deepEqual([first.boards, first.ticketCount], [[], 0])
    assert.deepEqual(last.boards, [
      { id: board.id, name: 'Other' },
      { id: boardId, name: 'Test' },
    ])
    assert.equal(last.ticketCount, 3)

    const ids = (skills: SkillSummary[]) => skills.map(({ id }) => id)
    assert.deepEqual(ids(await list('?status=held')), [held.id])
    assert.deepEqual(ids(await list(`?board=${board.id}`)), [shared.id])
    assert.deepEqual(ids(await list(`?board=${board.id}&status=held`)), [])
    assert.equal((await call('GET', '/skills?status=nope')).status, 400)
    assert.equal((await call('GET', '/skills?board=nope')).status, 404)

    await call('PATCH', `/boards/${board.id}`, { archived: true }, PERSON)
    assert.deepEqual((await list())[1].boards, [{ id: boardId, name: 'Test' }], 'archived boards are left out')
  })

  test('a person deletes a skill, from every ticket too', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { id } = await add({ ticketId: ticket.id })
    assert.equal((await call('DELETE', `/skills/${id}`, undefined, PERSON)).status, 204)
    assert.deepEqual(await ticketSkills(ticket.id), [])
    assert.equal((await call('GET', `/skills/${id}`)).status, 404)
    assert.equal((await call('DELETE', `/skills/${id}`, undefined, PERSON)).status, 404)
  })

  test('deleting a ticket leaves its skills in the library', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { id } = await add({ ticketId: ticket.id })
    await call('DELETE', `/tickets/${ticket.id}`)
    assert.deepEqual((await call<SkillDetail>('GET', `/skills/${id}`)).body.tickets, [])
  })
})

describe('the skills a run read', () => {
  const list = async (query = '') => (await call<SkillSummary[]>('GET', `/skills${query}`)).body
  const record = (ticketId: string, body: Record<string, unknown> = {}) =>
    call<RunRecord>('POST', `/tickets/${ticketId}/runs`, { agent: 'claude/opus/high', outcome: 'finished', ...body })
  const runs = async (ticketId: string) => (await call<RunRecord[]>('GET', `/tickets/${ticketId}/runs`)).body
  const uses = (skills: SkillSummary[]) => Object.fromEntries(skills.map((skill) => [skill.skillId, skill.uses]))

  test('are recorded with the run, each once, leaving out ids the library does not have', async () => {
    const ticket = await addTicket({ title: 'A' })
    const a = await add()
    const b = await add({ skillId: 'blender', name: 'Blender' })
    const { status, body } = await record(ticket.id, { skills: [b.id, 'nope', a.id, b.id], skillsOffered: 3 })
    assert.equal(status, 201)
    const named = [
      { id: b.id, name: 'Blender' },
      { id: a.id, name: 'Postgres' },
    ]
    assert.deepEqual([body.skills, body.skillsOffered], [named, 3])
    assert.deepEqual((await runs(ticket.id))[0].skills, named)
  })

  test('are none for a run that says nothing of them', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { body } = await record(ticket.id)
    assert.deepEqual([body.skills, body.skillsOffered], [[], null])
    assert.equal((await record(ticket.id, { skills: 'x' })).status, 400)
  })

  test('are counted over all boards, and for one board', async () => {
    const mine = await addTicket({ title: 'Mine' })
    const { board, ticket: theirs } = await otherBoard()
    const a = await add({ ticketId: mine.id })
    await link(theirs.id, a.id)
    await add({ skillId: 'unread', ticketId: mine.id })
    await record(mine.id, { skills: [a.id] })
    await record(theirs.id, { skills: [a.id] })
    const last = (await record(theirs.id, { skills: [a.id] })).body

    const all = await list()
    assert.deepEqual(uses(all), { postgres: 3, unread: 0 })
    const read = all.find((skill) => skill.id === a.id)!
    assert.equal(read.lastUsedAt, last.createdAt)
    assert.equal(all.find((skill) => skill.id !== a.id)!.lastUsedAt, null)
    assert.equal('boardUses' in read, false)
    assert.deepEqual(
      (await list(`?board=${board.id}`)).map((skill) => [skill.uses, skill.boardUses]),
      [[3, 2]],
    )
    assert.deepEqual((await list(`?board=${boardId}`)).map((skill) => [skill.skillId, skill.boardUses]).toSorted(), [
      ['postgres', 1],
      ['unread', 0],
    ])
  })

  test('keep counting when the run’s record is pruned, and go with the ticket or the skill', async () => {
    const ticket = await addTicket({ title: 'A' })
    const a = await add()
    await record(ticket.id, { skills: [a.id] })
    for (let i = 0; i < RUN_RECORDS_KEPT; i++) await record(ticket.id)
    assert.equal((await runs(ticket.id)).length <= RUN_RECORDS_KEPT, true)
    assert.deepEqual(uses(await list()), { postgres: 1 })

    await record(ticket.id, { skills: [a.id] })
    await call('DELETE', `/skills/${a.id}`, undefined, PERSON)
    assert.deepEqual((await runs(ticket.id))[0].skills, [])

    const b = await add({ skillId: 'blender' })
    await record(ticket.id, { skills: [b.id] })
    await call('DELETE', `/tickets/${ticket.id}`)
    assert.deepEqual(uses(await list()), { blender: 0 })
  })
})

describe("a ticket's skills", () => {
  test('links an active skill, once', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { id } = await add()
    const path = `/tickets/${ticket.id}/skills`
    const first = await call<TicketSkill>('POST', path, { skill: id, query: 'sql', origin: 'agent' })
    assert.deepEqual([first.status, first.body.query, first.body.origin], [201, 'sql', 'agent'])
    assert.equal(first.body.skillMd, '# Postgres')
    const again = await call<TicketSkill>('POST', path, { skill: id, query: 'other' })
    assert.deepEqual([again.status, again.body], [200, first.body])
    assert.equal((await ticketSkills(ticket.id)).length, 1)
  })

  test('turns down a skill that is not active, and what is not there', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { id } = await add({ scan: scan({ complete: false }) })
    const { status, body } = await link(ticket.id, id)
    assert.deepEqual([status, errorCode(body)], [409, 'skill_not_active'])
    assert.equal((await link(ticket.id, 'nope')).status, 404)
    assert.equal((await link('nope', id)).status, 404)
    assert.equal((await call('GET', '/tickets/nope/skills')).status, 404)
  })

  test('filters those its runs may use', async () => {
    const ticket = await addTicket({ title: 'A' })
    await findSkills(true)
    const off = await add({ ticketId: ticket.id })
    const on = await add({ skillId: 'other', ticketId: ticket.id })
    await patch(off.id, { enabled: false })
    assert.deepEqual(
      (await ticketSkills(ticket.id)).map((skill) => [skill.id, skill.usable]),
      [
        [off.id, false],
        [on.id, true],
      ],
    )
    assert.deepEqual(
      (await ticketSkills(ticket.id, '?usable=true')).map(({ id }) => id),
      [on.id],
    )
  })
})

describe('skill searches', () => {
  test('records what was looked for, and finds it again', async () => {
    const ticket = await addTicket({ title: 'A' })
    const { board, ticket: theirs } = await otherBoard()
    const { id: picked } = await add()
    const search = (body: Record<string, unknown>) => call<SkillSearch>('POST', '/skill-searches', body)
    const first = await search({ ticketId: ticket.id, query: 'Postgres', reason: 'SQL', results: 3, picked })
    assert.equal(first.status, 201)
    const { id, createdAt, doneAt, ...rest } = first.body
    assert.ok(id && createdAt && doneAt)
    assert.deepEqual(rest, {
      boardId,
      ticketId: ticket.id,
      query: 'Postgres',
      reason: 'SQL',
      origin: 'ticket',
      status: 'done',
      results: 3,
      picked,
      outcome: '',
    })
    const { body: second } = await search({ ticketId: theirs.id, query: 'redis', outcome: 'Nothing found' })

    const list = async (query: string) =>
      (await call<SkillSearch[]>('GET', `/skill-searches${query}`)).body.map((entry) => entry.id)
    assert.deepEqual((await list('')).slice(0, 2), [second.id, id], 'newest first')
    assert.deepEqual(await list(`?board=${board.id}`), [second.id])
    assert.deepEqual(await list(`?ticket=${ticket.id}`), [id])
    assert.deepEqual(await list(`?board=${boardId}&query=postgres`), [id])
    assert.deepEqual(await list('?status=open'), [])
    assert.equal((await call('GET', '/skill-searches?board=nope')).status, 404)

    assert.equal((await search({ ticketId: 'nope', query: 'x' })).status, 404)
    assert.equal((await search({ ticketId: ticket.id, query: 'x', picked: 'nope' })).status, 404)
    assert.equal((await search({ ticketId: ticket.id, query: ' ' })).status, 400)

    // The record of it outlives the skill and the ticket.
    await call('DELETE', `/skills/${picked}`, undefined, PERSON)
    await call('DELETE', `/tickets/${ticket.id}`)
    const { body: kept } = await call<SkillSearch[]>('GET', `/skill-searches?board=${boardId}`)
    assert.deepEqual(
      kept.map((entry) => [entry.id, entry.ticketId, entry.picked]),
      [[id, null, null]],
    )
  })
})

describe('a run that asks for a skill', () => {
  const WORKER = 'claude/opus/high'
  const ask = (ticketId: string, body: unknown, actor = WORKER) =>
    call<SkillSearch>('POST', `/tickets/${ticketId}/skill-searches`, body, actor)
  const close = (id: string, body: unknown) => call<SkillSearch>('PATCH', `/skill-searches/${id}`, body)

  /** A ticket in progress with the agent, on a new board that finds skills. */
  async function working(assignee: string | null = WORKER, column = 'In progress') {
    const columns = ['Todo', 'In progress', 'In review', 'Done']
    const { body: board } = await call<BoardSummary>('POST', '/boards', { name: 'Working', columns })
    await findSkills(true, board.id)
    switchBoard(board.id)
    return addTicket({ title: 'Textures', column, assignee })
  }
  beforeEach(() => void sql.run('DELETE FROM skill_searches'))

  test('leaves an open search for the loop, which closes it', async () => {
    const ticket = await working()
    const { status, body } = await ask(ticket.id, {
      query: ' Material \n Maker ',
      reason: 'The textures\nare made with it',
    })
    assert.equal(status, 201)
    const { id, createdAt, ...rest } = body
    assert.ok(createdAt)
    assert.deepEqual(rest, {
      boardId,
      ticketId: ticket.id,
      query: 'Material Maker',
      reason: 'The textures are made with it',
      origin: 'agent',
      status: 'open',
      results: 0,
      picked: null,
      outcome: '',
      doneAt: null,
    })
    const open = async () =>
      (await call<SkillSearch[]>('GET', `/skill-searches?ticket=${ticket.id}&status=open`)).body.map(
        (search) => search.id,
      )
    assert.deepEqual(await open(), [id])

    const { id: picked } = await add({ ticketId: ticket.id, query: 'Material Maker', origin: 'agent' })
    assert.equal((await ticketSkills(ticket.id))[0]!.origin, 'agent')
    assert.equal((await close(id, { status: 'done', picked: 'nope' })).status, 404)
    assert.equal((await close(id, { status: 'open' })).status, 400)
    assert.equal((await close('nope', { status: 'done' })).status, 404)
    const closed = await close(id, { status: 'done', results: 4, picked, outcome: 'downloaded' })
    assert.equal(closed.status, 200)
    assert.ok(closed.body.doneAt)
    assert.deepEqual(closed.body, {
      ...body,
      status: 'done',
      results: 4,
      picked,
      outcome: 'downloaded',
      doneAt: closed.body.doneAt,
    })
    assert.deepEqual(await open(), [])
    const again = await close(id, { status: 'done' })
    assert.deepEqual([again.status, errorCode(again.body)], [409, 'search_done'])
  })

  test('is the agent the ticket is assigned to, while it is in progress', async () => {
    const body = { query: 'blender' }
    const ticket = await working()
    for (const actor of ['codex/gpt-5/high', 'me']) {
      const refused = await ask(ticket.id, body, actor)
      assert.deepEqual([refused.status, errorCode(refused.body)], [403, 'not_assignee'], actor)
    }
    const nobody = await ask((await working(null)).id, body)
    assert.deepEqual([nobody.status, errorCode(nobody.body)], [403, 'not_assignee'])
    const inReview = await ask((await working(WORKER, 'In review')).id, body)
    assert.deepEqual([inReview.status, errorCode(inReview.body)], [403, 'not_in_progress'])
    assert.equal((await ask('nope', body)).status, 404)
    assert.equal((await ask(ticket.id, body)).status, 201)
  })

  test('asks for little: a short query and reason, twice per ticket', async () => {
    const ticket = await working()
    const bad = [{}, { query: ' ' }, { query: 'x'.repeat(61) }, { query: 'x', reason: 'x'.repeat(301) }]
    for (const body of bad) assert.equal((await ask(ticket.id, body)).status, 400)
    // Those the loop made for the ticket don't count.
    await call('POST', '/skill-searches', { ticketId: ticket.id, query: 'a' })
    await call('POST', '/skill-searches', { ticketId: ticket.id, query: 'b' })
    assert.equal((await ask(ticket.id, { query: 'x'.repeat(60), reason: 'x'.repeat(300) })).status, 201)
    assert.equal((await ask(ticket.id, { query: 'two' })).status, 201)
    const third = await ask(ticket.id, { query: 'three' })
    assert.deepEqual([third.status, errorCode(third.body)], [409, 'skill_search_limit'])
  })

  test('is turned down while the board finds no skills', async () => {
    const ticket = await working()
    await findSkills(false)
    const refused = await ask(ticket.id, { query: 'blender' })
    assert.deepEqual([refused.status, errorCode(refused.body)], [409, 'skills_off'])
  })

  test('gets the answer at once for what was searched in vain in the last 7 days, on any board', async () => {
    const theirs = await working()
    const record = async (query: string, outcome: string, days: number, picked: string | null = null) => {
      const { body } = await call<SkillSearch>('POST', '/skill-searches', {
        ticketId: theirs.id,
        query,
        outcome,
        picked,
      })
      const at = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString()
      sql.run('UPDATE skill_searches SET created_at = ?, done_at = ? WHERE id = ?', at, at, body.id)
    }
    const { id: picked } = await add()
    await record('Zdog', 'no result fits', 6.9)
    await record('old', 'no result fits', 7.1)
    await record('found', 'downloaded', 1, picked)
    await record('broken', 'failed: out of time', 1)
    await record('skipped', 'not searched: the ticket already got 2 skills', 1)
    await record('finished', 'not looked for: the run had finished with the ticket', 1)

    const vain = (await ask((await working()).id, { query: 'zdog' })).body
    assert.deepEqual([vain.status, vain.picked, vain.origin], ['done', null, 'agent'])
    assert.match(vain.outcome, /nothing was found before: no result fits$/)
    assert.ok(vain.doneAt)
    for (const query of ['old', 'found', 'broken', 'skipped', 'finished']) {
      assert.equal((await ask((await working()).id, { query })).body.status, 'open', query)
    }
    // The answer itself is no search: the 7 days don't start again with it.
    sql.run(`UPDATE skill_searches SET done_at = '2020-01-01T00:00:00.000Z' WHERE query = 'Zdog' AND origin = 'ticket'`)
    assert.equal((await ask((await working()).id, { query: 'Zdog' })).body.status, 'open')
  })

  test('publishes a change of the board', async () => {
    const ticket = await working()
    let id = ''
    assert.deepEqual(await changed(async () => void ({ id } = (await ask(ticket.id, { query: 'x' })).body)), [boardId])
    assert.deepEqual(await changed(() => close(id, { status: 'done' })), [boardId])
  })
})

test('every write publishes a change of the boards concerned', async () => {
  const ticket: Ticket = await addTicket({ title: 'A' })
  const { board, ticket: theirs } = await otherBoard()
  const both = [boardId, board.id].sort()
  let id = ''
  assert.deepEqual(await changed(async () => void ({ id } = await add({ ticketId: ticket.id }))), [boardId])
  assert.deepEqual(await changed(() => link(theirs.id, id)), [board.id])
  assert.deepEqual(await changed(() => patch(id, { rescan: true })), both)
  assert.deepEqual(await changed(() => patch(id, result(), LOOP)), both)
  assert.deepEqual(await changed(() => patch(id, { checked: { remoteHead: 'x' } }, LOOP)), both)
  const search = { ticketId: theirs.id, query: 'x' }
  assert.deepEqual(await changed(() => call('POST', '/skill-searches', search)), [board.id])
  assert.deepEqual(await changed(() => call('DELETE', `/skills/${id}`, undefined, PERSON)), both)
})
