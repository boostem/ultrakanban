import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { SKILL_STATUSES, type SkillFinding, type SkillSummary } from '@shared/domain'
import {
  findingPlace,
  groupSkills,
  searchResult,
  skillActions,
  skillLinks,
  skillText,
  sortFindings,
  unusedReason,
  usedBy,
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
  createdAt: '2027-01-01T00:00:00.000Z',
  updatedAt: '2027-01-01T00:00:00.000Z',
  boards: [],
  ticketCount: 0,
  ...over,
})

const scan = (over: Partial<NonNullable<SkillSummary['scan']>> = {}): NonNullable<SkillSummary['scan']> => ({
  verdict: 'CAUTION',
  score: 40,
  severity: 'MEDIUM',
  scanner: 'skillspector 2.14.0',
  llm: false,
  complete: true,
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
  })
})

describe('wording', () => {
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

  test('counts who uses a skill', () => {
    assert.equal(usedBy(skill()), 'no ticket has it yet')
    assert.equal(usedBy(skill({ ticketCount: 1, boards: [{ id: 'b', name: 'B' }] })), 'used by 1 ticket on 1 board')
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
