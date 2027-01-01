import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { canCheckSkill, SKILL_STATUSES, type SkillFinding, type SkillSummary } from '@shared/domain'
import {
  addedNote,
  boardsFindingSkills,
  boardSkillsHref,
  STATUS_LABELS,
  statusCounts,
  awaitsLoop,
  findingPlace,
  groupSkills,
  parseSkillSource,
  scanKind,
  searchResult,
  skillActions,
  skillLinks,
  skillText,
  skippedNote,
  sortFindings,
  unusedReason,
  unreadNote,
} from './skills.ts'

const skill = (over: Partial<SkillSummary> = {}): SkillSummary => ({
  id: 'a',
  name: 'pdf',
  description: '',
  source: 'acme/skills',
  skillId: 'pdf',
  ref: null,
  contentHash: null,
  installs: null,
  status: 'active',
  files: [],
  scan: null,
  allowedBy: null,
  addedBy: 'claude',
  error: null,
  rescanRequestedAt: null,
  remoteHead: null,
  checkedAt: null,
  updateRequestedAt: null,
  replacedAt: null,
  skippedUpdate: null,
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  boards: [],
  ticketCount: 0,
  uses: 0,
  lastUsedAt: null,
  ...over,
})

const scan = (over: Partial<NonNullable<SkillSummary['scan']>> = {}): NonNullable<SkillSummary['scan']> => ({
  verdict: 'CAUTION',
  score: 40,
  severity: 'MEDIUM',
  scanner: 'skillspector 2.14.0',
  llm: false,
  complete: true,
  error: null,
  scannedAt: '2027-01-01T00:00:00.000Z',
  findingCounts: {},
  ...over,
})

describe('grouping', () => {
  test('lists the groups in order, with the board’s active skills apart from the rest', () => {
    const library = [
      ...SKILL_STATUSES.map((status) => skill({ id: status, status })),
      skill({ id: 'used' }),
      skill({ id: 'held-on-board', status: 'held' }),
    ]
    const onBoard = library.filter(({ id }) => id === 'used' || id === 'held-on-board')
    assert.deepEqual(
      groupSkills(library, onBoard).map(({ label, collapsed, skills }) => [label, collapsed, skills.map((s) => s.id)]),
      [
        ['Used on this board', false, ['used']],
        ['Also in the library', false, ['active']],
        ['Not used', true, ['held', 'held-on-board']],
        ['Off', true, ['disabled']],
        ['Blocked', true, ['blocked']],
        ['Being fetched', true, ['requested']],
      ],
    )
  })

  test('orders those used on the board by last use, the never read ones last', () => {
    const library = [
      skill({ id: 'unread' }),
      skill({ id: 'old', lastUsedAt: '2027-01-01T00:00:00.000Z' }),
      skill({ id: 'also-unread' }),
      skill({ id: 'new', lastUsedAt: '2027-01-02T00:00:00.000Z' }),
    ]
    assert.deepEqual(
      groupSkills(library, library)[0].skills.map(({ id }) => id),
      ['new', 'old', 'unread', 'also-unread'],
    )
    assert.deepEqual(
      groupSkills(library, [])[0].skills.map(({ id }) => id),
      ['unread', 'old', 'also-unread', 'new'],
    )
  })

  test('leaves out empty groups', () => {
    assert.deepEqual(groupSkills([], []), [])
    assert.deepEqual(
      groupSkills([skill()], []).map((group) => group.id),
      ['library'],
    )
  })
})

describe('actions by status', () => {
  const actions = (over: Partial<SkillSummary>) => skillActions(skill(over))

  test('offers what each status allows', () => {
    assert.deepEqual(actions({ status: 'active' }), ['turnOff', 'rescan', 'delete'])
    assert.deepEqual(actions({ status: 'disabled' }), ['turnOn', 'rescan', 'delete'])
    assert.deepEqual(actions({ status: 'held' }), ['allow', 'rescan', 'delete'])
  })

  test('only lets a blocked skill be deleted', () => {
    assert.deepEqual(actions({ status: 'blocked' }), ['delete'])
  })

  test('offers no new scan while one is waiting', () => {
    assert.deepEqual(actions({ status: 'active', rescanRequestedAt: '2027-01-01T00:00:00.000Z' }), [
      'turnOff',
      'delete',
    ])
    assert.deepEqual(actions({ status: 'requested' }), ['delete'])
    assert.deepEqual(actions({ status: 'requested', error: 'no such repository' }), ['rescan', 'delete'])
  })

  test('offers a check for a newer version once a day, or after a failure', () => {
    const fetched = { ref: 'abc', checkedAt: '2027-01-01T00:00:00.000Z' }
    const recent = { ref: 'abc', checkedAt: new Date().toISOString() }
    assert.deepEqual(actions({ ...fetched, checkedAt: null }), ['turnOff', 'checkUpdate', 'rescan', 'delete'])
    assert.ok(canCheckSkill(skill(fetched), Date.parse('2027-01-02T00:00:00.000Z')))
    assert.ok(!canCheckSkill(skill(fetched), Date.parse('2027-01-01T23:59:59.000Z')))
    assert.ok(!actions(recent).includes('checkUpdate'))
    assert.ok(actions({ ...recent, error: 'Offline' }).includes('checkUpdate'))
    for (const status of ['held', 'disabled'] as const) {
      assert.ok(actions({ ref: 'abc', status }).includes('checkUpdate'), status)
    }
    assert.ok(!actions({ ref: 'abc', status: 'blocked' }).includes('checkUpdate'))
    const asked = { ref: 'abc', updateRequestedAt: '2027-01-01T00:00:00.000Z' }
    assert.deepEqual(actions(asked), ['turnOff', 'delete'])
  })
})

describe('why a skill is not used', () => {
  test('has nothing to say of an active one', () => {
    assert.equal(unusedReason(skill()), null)
  })

  test('names the reason for each other status', () => {
    for (const status of SKILL_STATUSES.filter((status) => status !== 'active')) {
      assert.ok(unusedReason(skill({ status })))
    }
  })

  test('says what held it', () => {
    const held = (over: Partial<SkillSummary>) => unusedReason(skill({ status: 'held', ...over }))
    assert.match(held({}) ?? '', /not been scanned/)
    assert.match(held({ scan: scan({ verdict: 'SAFE', complete: false }) }) ?? '', /could not finish/)
    assert.match(held({ scan: scan() }) ?? '', /said CAUTION/)
    const unfinished = scan({ verdict: 'SAFE', complete: false, error: 'Claude isn’t logged in.' })
    assert.equal(held({ scan: unfinished }), 'The deep scan did not finish: Claude isn’t logged in.')
  })
})

describe('wording', () => {
  test('says which kind of scan it was', () => {
    assert.deepEqual([scanKind(scan({ llm: true })), scanKind(scan())], ['Deep scan', 'Static scan'])
  })

  test('says what a newer version was not taken for', () => {
    const skipped = {
      ref: 'def',
      contentHash: 'h',
      verdict: 'CAUTION',
      score: 40,
      complete: true,
      error: null,
      scannedAt: '2027-01-01T00:00:00.000Z',
    } as const
    assert.equal(
      skippedNote({ ...skipped, findingCounts: { HIGH: 1, LOW: 2 } }),
      'A newer version wasn’t taken: CAUTION, 3 findings',
    )
    assert.equal(
      skippedNote({ ...skipped, verdict: 'SAFE', complete: false, findings: [] }),
      'A newer version wasn’t taken: SAFE from an incomplete scan, no findings',
    )
  })

  test('puts the worst findings first', () => {
    const findings = ['low', 'ODD', 'CRITICAL', 'Medium'].map((severity) => ({ severity }) as SkillFinding)
    assert.deepEqual(
      sortFindings(findings).map((finding) => finding.severity),
      ['CRITICAL', 'Medium', 'low', 'ODD'],
    )
  })

  test('says where a finding is', () => {
    assert.equal(findingPlace({ file: null, line: 3 }), null)
    assert.equal(findingPlace({ file: 'run.sh', line: null }), 'run.sh')
    assert.equal(findingPlace({ file: 'run.sh', line: 3 }), 'run.sh:3')
  })

  test('says how many tickets got a skill no run read', () => {
    assert.equal(unreadNote(skill()), 'no ticket has it yet')
    assert.equal(unreadNote(skill({ ticketCount: 1 })), 'Picked for 1 ticket, never read')
    assert.equal(unreadNote(skill({ ticketCount: 3 })), 'Picked for 3 tickets, never read')
  })

  test('links a skill to skills.sh and GitHub', () => {
    assert.deepEqual(skillLinks(skill()), {
      skillsSh: 'https://skills.sh/acme/skills/pdf',
      github: 'https://github.com/acme/skills',
    })
  })

  test('drops the front matter of a SKILL.md only', () => {
    assert.equal(skillText('---\nname: pdf\n---\n\n# PDF\n'), '# PDF')
    assert.equal(skillText('---\r\nname: pdf\r\n---\r\nText'), 'Text')
    assert.equal(skillText('# PDF\n\n---\n\nMore'), '# PDF\n\n---\n\nMore')
  })

  test('says what came of a search', () => {
    const result = (status: 'open' | 'done', picked: string | null, results: number) =>
      searchResult({ status, picked, results }, [skill()])
    assert.equal(result('open', null, 0), 'Searching…')
    assert.equal(result('done', 'a', 3), 'Took “pdf”')
    assert.equal(result('done', 'gone', 3), 'Took a skill since deleted')
    assert.equal(result('done', null, 2), 'Found 2 skills, took none')
    assert.equal(result('done', null, 0), 'Found nothing')
  })
})

describe('parseSkillSource', () => {
  const pdf = { source: 'acme/agent-skills', skillId: 'pdf' }

  test('takes the four forms', () => {
    for (const text of [
      'acme/agent-skills@pdf',
      '  acme/agent-skills/pdf\n',
      'https://skills.sh/acme/agent-skills/pdf',
      'skills.sh/acme/agent-skills/pdf/',
      'https://www.skills.sh/acme/agent-skills/pdf?tab=files#top',
      'https://github.com/acme/agent-skills/tree/main/skills/pdf',
      'https://GitHub.com/acme/agent-skills/tree/main/pdf/',
      'github.com/acme/agent-skills/blob/v1.0/.claude/skills/pdf/SKILL.md',
      'http://github.com/acme/agent-skills/blob/main/pdf/SKILL.md?plain=1',
    ]) {
      assert.deepEqual(parseSkillSource(text), pdf, text)
    }
    assert.deepEqual(parseSkillSource('a_b/.github@My_Skill.v2'), { source: 'a_b/.github', skillId: 'My_Skill.v2' })
  })

  test('rejects anything else', () => {
    for (const text of [
      '',
      'pdf',
      'acme/agent-skills',
      'acme@pdf',
      'acme/agent-skills@',
      'acme/agent-skills@pdf@v2',
      'acme/agent-skills/skills/pdf',
      'acme/agent-skills@two words',
      'npx skills add acme/agent-skills@pdf',
      'acme/agent-skills@../pdf',
      'acme/agent-skills@..',
      'acme/agent-skills@-pdf',
      'acme/agent-skills@react:components',
      '../agent-skills@pdf',
      '-acme/agent-skills@pdf',
      'acme/..@pdf',
      'acme/-x@pdf',
      'open.feishu.cn/agent-skills/pdf',
      'https://example.com/acme/agent-skills/pdf',
      'git@github.com:acme/agent-skills',
      'https://skills.sh/acme/agent-skills',
      'https://skills.sh/acme/agent-skills/pdf/extra',
      'https://github.com/acme/agent-skills',
      'https://github.com/acme/agent-skills/pdf',
      'https://github.com/acme/agent-skills/tree/main',
      'https://github.com/acme/agent-skills/blob/main/SKILL.md',
      'https://github.com/acme/agent-skills/blob/main/pdf/README.md',
      'https://github.com/acme/agent-skills/issues/pdf',
      'github.com/acme/agent-skills',
      `acme/agent-skills@${'x'.repeat(201)}`,
    ]) {
      assert.equal(parseSkillSource(text), null, text)
    }
  })
})

describe('a skill added by hand', () => {
  test('awaits a loop until it is scanned or that failed, as does a rescan', () => {
    assert.equal(awaitsLoop(skill({ status: 'requested' })), true)
    assert.equal(awaitsLoop(skill({ status: 'requested', error: 'No' })), false)
    assert.equal(awaitsLoop(skill()), false)
    assert.equal(awaitsLoop(skill({ status: 'held', rescanRequestedAt: '2027-01-01T00:00:00Z' })), true)
    assert.equal(awaitsLoop(skill({ updateRequestedAt: '2027-01-01T00:00:00Z' })), true)
    assert.match(unusedReason({ status: 'requested', scan: null, error: 'No' }) ?? '', /Add it again/)
  })

  test('is told of by what the library had', () => {
    const name = '“pdf”'
    const requested = skill({ status: 'requested' })
    assert.equal(addedNote(requested, undefined), `${name} will be fetched and scanned`)
    assert.equal(addedNote(requested, requested), `${name} is already being fetched`)
    assert.equal(addedNote(requested, skill({ status: 'requested', error: 'No' })), `${name} will be fetched again`)
    assert.equal(addedNote(skill(), skill()), `The library already has ${name}`)
    assert.equal(
      addedNote(skill({ updateRequestedAt: '2027-01-01T00:00:00Z' }), skill()),
      `The library already has ${name} and will check for a newer version`,
    )
    const blocked = skill({ status: 'blocked' })
    assert.equal(addedNote(blocked, blocked), `The library already has ${name}. Not used: ${unusedReason(blocked)}`)
  })
})

describe('the library’s headline numbers', () => {
  test('counts the skills of each status', () => {
    const library = [skill(), skill(), skill({ status: 'held' }), skill({ status: 'requested' })]
    assert.deepEqual(statusCounts(library), { active: 2, held: 1, blocked: 0, disabled: 0, requested: 1 })
  })

  test('counts the boards that find skills, leaving out archived ones', () => {
    const boards = [
      { archived: false, agentFindSkills: true },
      { archived: true, agentFindSkills: true },
      { archived: false, agentFindSkills: false },
    ]
    assert.equal(boardsFindingSkills(boards), 1)
  })

  test('has a label for every status', () => {
    assert.deepEqual(Object.keys(STATUS_LABELS).toSorted(), [...SKILL_STATUSES].toSorted())
  })

  test('links a board to its Skills dialog', () => {
    assert.equal(boardSkillsHref('b1'), '/b/b1?skills=1')
  })
})
