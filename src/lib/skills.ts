/** What the Skills list makes of the library (see `Skill`): its groups, what can be done with a skill, and its wording. */
import type { Skill, SkillFinding, SkillScan, SkillSearch, SkillStatus, SkillSummary } from '@shared/domain'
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
 */
export function groupSkills(library: readonly SkillSummary[], onBoard: readonly SkillSummary[]): SkillGroup[] {
  const used = new Set(onBoard.map((skill) => skill.id))
  const groupOf = (skill: SkillSummary): SkillGroupId =>
    skill.status !== 'active' ? skill.status : used.has(skill.id) ? 'used' : 'library'
  return GROUPS.map((group) => ({ ...group, skills: library.filter((skill) => groupOf(skill) === group.id) })).filter(
    (group) => group.skills.length,
  )
}

export type SkillAction = 'turnOff' | 'turnOn' | 'allow' | 'rescan' | 'delete'

const STATUS_ACTIONS: Record<SkillStatus, readonly SkillAction[]> = {
  active: ['turnOff', 'rescan', 'delete'],
  disabled: ['turnOn', 'rescan', 'delete'],
  held: ['allow', 'rescan', 'delete'],
  blocked: ['delete'],
  requested: ['rescan', 'delete'],
}

/**
 * What a person can do with a skill. A new scan isn't offered while one is waiting, and a requested skill is waiting for
 * its first one unless that failed.
 */
export function skillActions({
  status,
  error,
  rescanRequestedAt,
}: Pick<Skill, 'status' | 'error' | 'rescanRequestedAt'>): SkillAction[] {
  const waiting = rescanRequestedAt !== null || (status === 'requested' && error === null)
  return STATUS_ACTIONS[status].filter((action) => action !== 'rescan' || !waiting)
}

/** Why a skill isn't used; null for one that is. */
export function unusedReason({
  status,
  scan,
}: {
  status: SkillStatus
  scan: Pick<SkillScan, 'verdict' | 'complete'> | null
}): string | null {
  switch (status) {
    case 'active':
      return null
    case 'disabled':
      return 'Turned off by a person.'
    case 'requested':
      return 'Waiting for an agent loop to fetch and scan it.'
    case 'blocked':
      return 'The scan said not to install it.'
    case 'held':
      if (!scan) return 'It has not been scanned.'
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

export const usedBy = ({ ticketCount, boards }: Pick<SkillSummary, 'ticketCount' | 'boards'>) =>
  ticketCount ? `used by ${plural(ticketCount, 'ticket')} on ${plural(boards.length, 'board')}` : 'no ticket has it yet'

export const skillLinks = ({ source, skillId }: Pick<Skill, 'source' | 'skillId'>) => ({
  skillsSh: `https://skills.sh/${source}/${skillId}`,
  github: `https://github.com/${source}`,
})

/** A SKILL.md without the YAML block it starts with, which markdown would show as a heading. */
export const skillText = (skillMd: string) => skillMd.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*(\r?\n|$)/, '').trim()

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
