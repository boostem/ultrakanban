import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import type { BoardSummary } from '../shared/domain.ts'
import { BOARD_EXPORT_FORMAT, type BoardExport } from '../shared/schemas.ts'
import { call } from './test-app.ts'

describe('board export and import', () => {
  before(() => void (process.env.TYPESAFE_API_KEY = 'ts_key'))
  after(() => void delete process.env.TYPESAFE_API_KEY)

  const settings = {
    githubRepo: 'acme/app',
    agentEnabled: true,
    agentName: 'bob',
    agentModel: 'sonnet',
    agentEffort: 'high',
    agentConcurrency: 3,
    agentMaxTurns: 80,
    agentConflictConcurrency: 1,
    agentConflictModel: 'haiku',
    agentConflictEffort: 'low',
    agentCiModel: 'opus',
    agentCiEffort: 'medium',
    agentBacklog: true,
    agentAllSkills: true,
    agentDocker: true,
    autoMerge: true,
    mergeMethod: 'squash',
    ignoreBillingFailures: true,
    deleteMergedBranches: true,
    archiveDoneDays: 7,
    approvalSize: 'L',
    jevEnabled: true,
    jevModels: ['sonnet', 'opus'],
    jevThreshold: 0.6,
    jevOnlyLower: true,
    jevCombine: 'higher',
    jevMode: 'on',
  } as const

  test('carries the board settings, with agents, auto-merge and Jev switched off on import', async () => {
    const { body: board } = await call<BoardSummary>('POST', '/boards', { name: 'Settings', columns: ['Todo'] })
    const patched = await call('PATCH', `/boards/${board.id}`, {
      ...settings,
      notifyUrl: 'https://ntfy.sh/secret-topic',
    })
    assert.equal(patched.status, 200, JSON.stringify(patched.body))

    const { body: exported } = await call<BoardExport>('GET', `/boards/${board.id}/export`)
    assert.deepEqual(exported.settings, { ...settings, localRepoPath: null })
    assert.doesNotMatch(JSON.stringify(exported), /secret-topic/)

    const { body: imported } = await call<BoardSummary>('POST', '/boards/import', exported)
    for (const [key, value] of Object.entries(settings)) {
      const expected = ['agentEnabled', 'autoMerge', 'jevEnabled'].includes(key) ? false : value
      assert.deepEqual(imported[key as keyof BoardSummary], expected, key)
    }
    assert.equal(imported.notifyUrl, null)

    const { body: reexported } = await call<BoardExport>('GET', `/boards/${imported.id}/export`)
    assert.deepEqual(reexported.settings, {
      ...exported.settings,
      agentEnabled: false,
      autoMerge: false,
      jevEnabled: false,
    })
  })

  test('imports a file made before settings were exported', async () => {
    const { status, body } = await call<BoardSummary>('POST', '/boards/import', {
      format: BOARD_EXPORT_FORMAT,
      board: { name: 'Old', description: '', reviewColumn: null, doneColumn: null },
      columns: [{ name: 'Todo', color: 'gray', wipLimit: null }],
      tags: [],
      epics: [],
      tickets: [{ title: 'A', column: 'Todo' }],
    })
    assert.equal(status, 201)
    assert.equal(body.name, 'Old')
    assert.equal(body.agentEnabled, false)
    assert.equal(body.githubRepo, null)
    assert.equal(body.agentModel, null)
  })
})
