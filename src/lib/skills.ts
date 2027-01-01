/** What the Skills list makes of the library (see `Skill`): its groups, what can be done with a skill, and its wording. */
import {
  type BoardSummary,
  canCheckSkill,
  type Skill,
  type SkillDetail,
  type SkillFinding,
  type SkillScan,
  type SkillSearch,
  type SkillStatus,
  type SkillSummary,
} from '@shared/domain'
import { plural } from './format'

export type SkillGroupId = 'used' | 'library' | 'held' | 'disabled' | 'blocked' | 'requested'

export interface SkillGroup {
  id: SkillGroupId
  label: string
  /** Whether the list starts with it closed. */
  collapsed: boolean
  skills: SkillSummary[]
}

const GROUPS: readonly Omit<SkillGroup, 'skills'>[] = [
  { id: 'used', label: 'Used on this board', collapsed: false },
  { id: 'library', label: 'Also in the library', collapsed: false },
  { id: 'held', label: 'Not used', collapsed: true },
  { id: 'disabled', label: 'Off', collapsed: true },
  { id: 'blocked', label: 'Blocked', collapsed: true },
  { id: 'requested', label: 'Being fetched', collapsed: true },
]

/**
 * The library in the list's groups, leaving out the empty ones. An active skill is "used on this board" when one of the
 * board's tickets got it (`onBoard`, the library filtered by the board); every other status has a group of its own.
 * Those used on the board come by last use, the ones no run has read last.
 */
export function groupSkills(library: readonly SkillSummary[], onBoard: readonly SkillSummary[]): SkillGroup[] {
  const used = new Set(onBoard.map((skill) => skill.id))
  const groupOf = (skill: SkillSummary): SkillGroupId =>
    skill.status !== 'active' ? skill.status : used.has(skill.id) ? 'used' : 'library'
  const inGroup = (id: SkillGroupId) => {
    const skills = library.filter((skill) => groupOf(skill) === id)
    return id === 'used' ? skills.toSorted((a, b) => (b.lastUsedAt ?? '').localeCompare(a.lastUsedAt ?? '')) : skills
  }
  return GROUPS.map((group) => ({ ...group, skills: inGroup(group.id) })).filter((group) => group.skills.length)
}

// What the loop can fetch (see skill_fetch in scripts/agent-loop/skills.sh): a GitHub repository, whose owner has no
// dots (with one it is another site), and a skill's name, which is a directory's.
const SOURCE = /^[A-Za-z0-9_][A-Za-z0-9_-]*\/(?!-|\.+$)[\w.-]+$/
const SKILL_NAME = /^[A-Za-z0-9_][\w.-]*$/

/** The skill's place in the path of a skills.sh or GitHub link: `[owner, repository, skill]`, or null. */
function linkedSkill(host: string, path: string): [string, string, string] | null {
  const [owner = '', repo = '', ...rest] = path.split('/')
  if (host === 'skills.sh') return rest.length === 1 ? [owner, repo, rest[0]] : null
  // A skill's directory (tree/<ref>/…/<skill>) or its SKILL.md (blob/<ref>/…/<skill>/SKILL.md).
  const [kind, , ...directories] = rest
  const name = kind === 'tree' ? directories.at(-1) : directories.at(-1) === 'SKILL.md' ? directories.at(-2) : null
  return (kind === 'tree' || kind === 'blob') && name ? [owner, repo, name] : null
}

/**
 * The skill a person means by `owner/repo@skill`, `owner/repo/skill`, or a skills.sh or GitHub link to one; null for
 * anything else. A link's branch or commit is not kept: a skill is fetched at its newest version.
 */
export function parseSkillSource(text: string): { source: string; skillId: string } | null {
  const input = text.trim()
  const link = /^(?:https?:\/\/)?(?:www\.)?(skills\.sh|github\.com)\/([^?#]*)/i.exec(input)
  const parts = link
    ? linkedSkill(link[1].toLowerCase(), link[2].replace(/\/+$/, ''))
    : /^([^/@]+)\/([^/@]+)[/@]([^/@]+)$/.exec(input)?.slice(1)
  if (!parts) return null
  const [owner, repo, skillId] = parts
  const source = `${owner}/${repo}`
  const fits = source.length <= 200 && skillId.length <= 200
  return fits && SOURCE.test(source) && SKILL_NAME.test(skillId) ? { source, skillId } : null
}

/**
 * Whether a loop has yet to see to the skill: a new one, until fetching it failed, or one a person wants rescanned or
 * checked for a newer version.
 */
export const awaitsLoop = ({
  status,
  error,
  rescanRequestedAt,
  updateRequestedAt,
}: Pick<Skill, 'status' | 'error' | 'rescanRequestedAt' | 'updateRequestedAt'>) =>
  rescanRequestedAt !== null || updateRequestedAt !== null || (status === 'requested' && error === null)

/** What to tell who added a skill by hand: `before` is the library's record of it, if it had one. */
export function addedNote(
  skill: Pick<Skill, 'name' | 'status' | 'error' | 'updateRequestedAt'> & {
    scan: Pick<SkillScan, 'verdict' | 'complete' | 'error'> | null
  },
  before: Pick<Skill, 'error'> | undefined,
): string {
  const name = `“${skill.name}”`
  if (!before) return `${name} will be fetched and scanned`
  if (skill.status === 'requested') {
    return before.error === null ? `${name} is already being fetched` : `${name} will be fetched again`
  }
  const reason = unusedReason(skill)
  const check = skill.updateRequestedAt ? ' and will check for a newer version' : ''
  return `The library already has ${name}${check}${reason ? `. Not used: ${reason}` : ''}`
}

export type SkillAction = 'turnOff' | 'turnOn' | 'allow' | 'checkUpdate' | 'rescan' | 'delete'

const STATUS_ACTIONS: Record<SkillStatus, readonly SkillAction[]> = {
  active: ['turnOff', 'checkUpdate', 'rescan', 'delete'],
  disabled: ['turnOn', 'checkUpdate', 'rescan', 'delete'],
  held: ['allow', 'checkUpdate', 'rescan', 'delete'],
  blocked: ['delete'],
  requested: ['rescan', 'delete'],
}

/**
 * What a person can do with a skill. A new scan isn't offered while one is waiting, and a requested skill is waiting for
 * its first one unless that failed. Nor is a check for a newer version, which is made at most once a day.
 */
export function skillActions(
  skill: Pick<Skill, 'status' | 'ref' | 'error' | 'checkedAt' | 'rescanRequestedAt' | 'updateRequestedAt'>,
): SkillAction[] {
  const waiting = awaitsLoop(skill)
  return STATUS_ACTIONS[skill.status].filter((action) => {
    if (action === 'checkUpdate') return !waiting && canCheckSkill(skill)
    return action !== 'rescan' || !waiting
  })
}

/** What to say of a newer version that wasn't taken, which the skill goes on without. */
export function skippedNote(
  skipped: NonNullable<SkillSummary['skippedUpdate']> | NonNullable<SkillDetail['skippedUpdate']>,
): string {
  const count =
    'findings' in skipped
      ? skipped.findings.length
      : Object.values(skipped.findingCounts).reduce((sum, severity) => sum + severity, 0)
  const verdict = skipped.complete ? skipped.verdict : `${skipped.verdict} from an incomplete scan`
  return `A newer version wasn’t taken: ${verdict}, ${count ? plural(count, 'finding') : 'no findings'}`
}

/** What kind of scan it was: SkillSpector's rules alone, or Claude reading the skill after them. */
export const scanKind = ({ llm }: Pick<SkillScan, 'llm'>) => (llm ? 'Deep scan' : 'Static scan')

/** Why a skill isn't used; null for one that is. */
export function unusedReason({
  status,
  scan,
  error,
}: {
  status: SkillStatus
  scan: (Pick<SkillScan, 'verdict' | 'complete'> & Partial<Pick<SkillScan, 'error'>>) | null
  error?: string | null
}): string | null {
  switch (status) {
    case 'active':
      return null
    case 'disabled':
      return 'Turned off by a person.'
    case 'requested':
      return error
        ? 'It could not be fetched and scanned. Add it again to retry.'
        : 'Waiting for an agent loop to fetch and scan it.'
    case 'blocked':
      return 'The scan said not to install it.'
    case 'held':
      if (!scan) return 'It has not been scanned.'
      if (scan.error) return `The deep scan did not finish: ${scan.error}`
      if (!scan.complete) return 'The scan could not finish all of its checks.'
      return `The scan said ${scan.verdict}, and only SAFE skills are used.`
  }
}

const SEVERITIES = ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW']

/** The worst findings first; severities nobody knows last. */
export function sortFindings(findings: readonly SkillFinding[]): SkillFinding[] {
  const rank = ({ severity }: SkillFinding) => {
    const index = SEVERITIES.indexOf(severity.toUpperCase())
    return index < 0 ? SEVERITIES.length : index
  }
  return findings.toSorted((a, b) => rank(a) - rank(b))
}

export const findingPlace = ({ file, line }: Pick<SkillFinding, 'file' | 'line'>) =>
  file === null ? null : line === null ? file : `${file}:${line}`

/** What is said of a skill no run has read: how many tickets it was picked for. */
export const unreadNote = ({ ticketCount }: Pick<SkillSummary, 'ticketCount'>) =>
  ticketCount ? `Picked for ${plural(ticketCount, 'ticket')}, never read` : 'no ticket has it yet'

export const skillLinks = ({ source, skillId }: Pick<Skill, 'source' | 'skillId'>) => ({
  skillsSh: `https://skills.sh/${source}/${skillId}`,
  github: `https://github.com/${source}`,
})

/** A SKILL.md without the YAML block it starts with, which markdown would show as a heading. */
export const skillText = (skillMd: string) => skillMd.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trim()

/** The query of a board's URL that opens its Skills dialog. */
export const SKILLS_PARAM = 'skills'

export const boardSkillsHref = (boardId: string) => `/b/${boardId}?${SKILLS_PARAM}=1`

/** A skill's status in a word or two, as the library's table says it. */
export const STATUS_LABELS: Record<SkillStatus, string> = {
  active: 'In use',
  held: 'Not used',
  blocked: 'Blocked',
  disabled: 'Off',
  requested: 'Being fetched',
}

/** How many of the library's skills have each status. */
export function statusCounts(library: readonly Pick<Skill, 'status'>[]): Record<SkillStatus, number> {
  const counts = { active: 0, held: 0, blocked: 0, disabled: 0, requested: 0 }
  for (const { status } of library) counts[status]++
  return counts
}

/** How many boards have "Find skills for use cases" on, leaving out archived ones: their loops alone fetch skills. */
export const boardsFindingSkills = (boards: readonly Pick<BoardSummary, 'archived' | 'agentFindSkills'>[]) =>
  boards.filter((board) => !board.archived && board.agentFindSkills).length

/** How many of a board's searches the list shows. */
export const SEARCHES_SHOWN = 20

/** What came of a search, in a few words. */
export function searchResult(
  { status, picked, results }: Pick<SkillSearch, 'status' | 'picked' | 'results'>,
  library: readonly Pick<SkillSummary, 'id' | 'name'>[],
): string {
  if (status === 'open') return 'Searching…'
  if (picked) {
    const name = library.find((skill) => skill.id === picked)?.name
    return name ? `Took “${name}”` : 'Took a skill since deleted'
  }
  return results ? `Found ${plural(results, 'skill')}, took none` : 'Found nothing'
}
