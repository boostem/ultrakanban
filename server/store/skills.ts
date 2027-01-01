import {
  canCheckSkill,
  IN_PROGRESS_COLUMN,
  MAX_ASKED_SEARCHES,
  SKILL_CHECK_HOURS,
  VAIN_SEARCH_DAYS,
} from '../../shared/domain.ts'
import type {
  Skill,
  SkillDetail,
  SkillFile,
  SkillFinding,
  SkillOrigin,
  SkillScan,
  SkillSearch,
  SkillSearchStatus,
  SkillSettings,
  SkillStatus,
  SkillSummary,
  SkippedUpdate,
  TicketSkill,
} from '../../shared/domain.ts'
import type {
  AskForSkillInput,
  ChangeSkillInput,
  CloseSkillSearchInput,
  LinkSkillInput,
  RecordSkillSearch,
  ReportSkillInput,
  ScanResult,
  SkillCheckResult,
} from '../../shared/schemas.ts'
import { newId, now, sql, touchBoard, updateRow } from '../db.ts'
import { conflict, HttpError, notFound } from '../errors.ts'
import { getBoard, listBoards } from './boards.ts'
import { getColumn } from './columns.ts'
import { getTicket, isAgentOf, requirePerson } from './tickets.ts'

interface SkillRow {
  id: string
  name: string
  description: string
  source: string
  skill_id: string
  ref: string | null
  content_hash: string | null
  installs: number | null
  status: SkillStatus
  disabled: number
  skill_md: string
  files: string
  scan: string | null
  allowed_by: string | null
  added_by: string
  error: string | null
  rescan_requested_at: string | null
  remote_head: string | null
  checked_at: string | null
  update_requested_at: string | null
  replaced_at: string | null
  skipped_update: string | null
  created_at: string
  updated_at: string
}

interface SearchRow {
  id: string
  board_id: string
  ticket_id: string | null
  query: string
  reason: string
  origin: SkillOrigin
  status: SkillSearchStatus
  results: number
  picked: string | null
  outcome: string
  created_at: string
  done_at: string | null
}

const toSkill = (row: SkillRow): Skill => ({
  id: row.id,
  name: row.name,
  description: row.description,
  source: row.source,
  skillId: row.skill_id,
  ref: row.ref,
  contentHash: row.content_hash,
  installs: row.installs,
  status: row.status,
  skillMd: row.skill_md,
  files: JSON.parse(row.files) as SkillFile[],
  scan: row.scan === null ? null : { error: null, ...(JSON.parse(row.scan) as Omit<SkillScan, 'error'>) },
  allowedBy: row.allowed_by,
  addedBy: row.added_by,
  error: row.error,
  rescanRequestedAt: row.rescan_requested_at,
  remoteHead: row.remote_head,
  checkedAt: row.checked_at,
  updateRequestedAt: row.update_requested_at,
  replacedAt: row.replaced_at,
  skippedUpdate: row.skipped_update === null ? null : (JSON.parse(row.skipped_update) as SkippedUpdate),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const toSearch = (row: SearchRow): SkillSearch => ({
  id: row.id,
  boardId: row.board_id,
  ticketId: row.ticket_id,
  query: row.query,
  reason: row.reason,
  origin: row.origin,
  status: row.status,
  results: row.results,
  picked: row.picked,
  outcome: row.outcome,
  createdAt: row.created_at,
  doneAt: row.done_at,
})

/** What a skill's status is decided from. */
export interface SkillFacts {
  /** The scan of the skill's content; null while it was never scanned. */
  scan: Pick<SkillScan, 'verdict' | 'complete'> | null
  contentHash: string | null
  /** Whether a person turned it off, and hasn't turned it on since. */
  disabled: boolean
  /** The person who chose "Use anyway", and the content they chose it for. */
  allowed: { by: string; contentHash: string | null } | null
}

/**
 * The one rule that decides whether a skill is used, from its scan alone and for every board: SkillSpector's install
 * gate ("allow only complete, `SAFE` scans"), with nobody asked.
 *
 * - `DO_NOT_INSTALL` blocks it, whatever a person chose.
 * - One a person turned off stays off until they turn it on.
 * - A complete `SAFE` scan makes it active; anything else holds it, unless a person chose to use this very content
 *   anyway.
 *
 * `allowedBy` is who still allows it: the choice is dropped when the content changed or the scan blocks it.
 */
export function decideSkill({ scan, contentHash, disabled, allowed }: SkillFacts): {
  status: SkillStatus
  allowedBy: string | null
} {
  if (scan?.verdict === 'DO_NOT_INSTALL') return { status: 'blocked', allowedBy: null }
  const allowedBy = allowed && allowed.contentHash === contentHash ? allowed.by : null
  if (disabled) return { status: 'disabled', allowedBy }
  if (!scan) return { status: 'requested', allowedBy }
  const safe = scan.verdict === 'SAFE' && scan.complete
  return { status: safe || allowedBy ? 'active' : 'held', allowedBy }
}

/**
 * Whether a ticket's runs may use a skill: the ticket got it, it is active, and the ticket's board finds skills
 * (`agentFindSkills`).
 */
export const usable = (ticketId: string, skillId: string) =>
  Boolean(
    sql.get(
      `SELECT 1 FROM ticket_skills ts
       JOIN skills s ON s.id = ts.skill_id
       JOIN tickets t ON t.id = ts.ticket_id
       JOIN boards b ON b.id = t.board_id
       WHERE ts.ticket_id = ? AND ts.skill_id = ? AND s.status = 'active' AND b.agent_find_skills = 1`,
      ticketId,
      skillId,
    ),
  )

function getRow(id: string): SkillRow {
  const row = sql.get<SkillRow>('SELECT * FROM skills WHERE id = ?', id)
  if (!row) throw notFound('Skill', id)
  return row
}

const findRow = (source: string, skillId: string) =>
  sql.get<SkillRow>('SELECT * FROM skills WHERE source = ? AND skill_id = ?', source, skillId)

/** Marks the boards whose tickets got the skill as changed. */
function touchSkillBoards(id: string) {
  const boards = sql.all<{ id: string }>(
    `SELECT DISTINCT t.board_id AS id FROM ticket_skills ts JOIN tickets t ON t.id = ts.ticket_id WHERE ts.skill_id = ?`,
    id,
  )
  for (const board of boards) touchBoard(board.id)
}

/** A scan with its findings counted by severity. */
function counted<T extends { findings: SkillFinding[] }>({ findings, ...rest }: T) {
  const findingCounts: Record<string, number> = {}
  for (const { severity } of findings) findingCounts[severity] = (findingCounts[severity] ?? 0) + 1
  return { ...rest, findingCounts }
}

function toSummary(row: SkillRow): Omit<SkillSummary, 'boards' | 'ticketCount' | 'uses' | 'lastUsedAt' | 'boardUses'> {
  const { skillMd: _skillMd, scan, skippedUpdate, ...skill } = toSkill(row)
  return { ...skill, scan: scan && counted(scan), skippedUpdate: skippedUpdate && counted(skippedUpdate) }
}

export const getSkillSettings = (): SkillSettings => ({
  deepScan: sql.get<{ deep_scan: number }>('SELECT deep_scan FROM skill_settings WHERE id = 1')!.deep_scan === 1,
})

export function setSkillSettings({ deepScan }: SkillSettings, actor: string): SkillSettings {
  // A run could otherwise switch off the review of what it is about to read.
  requirePerson(actor, 'change the settings of the skill library')
  sql.run('UPDATE skill_settings SET deep_scan = ? WHERE id = 1', Number(deepScan))
  return getSkillSettings()
}

/** The library, newest first. */
export function listSkills({ status, board }: { status?: SkillStatus; board?: string } = {}): SkillSummary[] {
  if (board) getBoard(board)
  const rows = sql.all<SkillRow>(
    `SELECT * FROM skills s
     WHERE (?1 IS NULL OR s.status = ?1)
       AND (?2 IS NULL OR EXISTS (
         SELECT 1 FROM ticket_skills ts JOIN tickets t ON t.id = ts.ticket_id WHERE ts.skill_id = s.id AND t.board_id = ?2))
     ORDER BY s.created_at DESC, s.rowid DESC`,
    status ?? null,
    board ?? null,
  )
  const links = sql.all<{ skill_id: string; board_id: string; tickets: number }>(
    `SELECT ts.skill_id, t.board_id, count(*) AS tickets FROM ticket_skills ts JOIN tickets t ON t.id = ts.ticket_id
     GROUP BY ts.skill_id, t.board_id`,
  )
  const boards = links.length ? listBoards().filter(({ archived }) => !archived) : []
  const uses = sql.all<{ skill_id: string; uses: number; last: string; board_uses: number | null }>(
    `SELECT rs.skill_id, count(*) AS uses, max(rs.created_at) AS last, sum(t.board_id = ?) AS board_uses
     FROM run_skills rs JOIN tickets t ON t.id = rs.ticket_id GROUP BY rs.skill_id`,
    board ?? null,
  )
  return rows.map((row) => {
    const own = links.filter((link) => link.skill_id === row.id)
    const used = uses.find((use) => use.skill_id === row.id)
    return {
      ...toSummary(row),
      boards: boards
        .filter(({ id }) => own.some((link) => link.board_id === id))
        .map(({ id, name }) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
      ticketCount: own.reduce((sum, link) => sum + link.tickets, 0),
      uses: used?.uses ?? 0,
      lastUsedAt: used?.last ?? null,
      ...(board ? { boardUses: used?.board_uses ?? 0 } : {}),
    }
  })
}

export function getSkill(id: string): SkillDetail {
  const skill = toSkill(getRow(id))
  const tickets = sql.all<{ id: string; number: number; title: string; board_id: string; board_name: string }>(
    `SELECT t.id, t.number, t.title, b.id AS board_id, b.name AS board_name
     FROM ticket_skills ts JOIN tickets t ON t.id = ts.ticket_id JOIN boards b ON b.id = t.board_id
     WHERE ts.skill_id = ? ORDER BY ts.created_at DESC, ts.rowid DESC`,
    id,
  )
  return {
    ...skill,
    tickets: tickets.map(({ board_id, board_name, ...ticket }) => ({
      ...ticket,
      board: { id: board_id, name: board_name },
    })),
  }
}

/** The columns a scan result fills in, with the status it leads to. */
function scannedFields(result: ScanResult, decided: ReturnType<typeof decideSkill>) {
  return {
    name: result.name,
    description: result.description,
    ref: result.ref,
    content_hash: result.contentHash,
    skill_md: result.skillMd,
    files: JSON.stringify(result.files),
    scan: JSON.stringify(result.scan),
    status: decided.status,
    allowed_by: decided.allowedBy,
  }
}

/** What is known of a skill's repository once the skill was fetched at its newest commit. */
const fetchedFields = (ref: string) => ({ remote_head: ref, checked_at: now() })

function insertSkill(source: string, skillId: string, actor: string) {
  const id = newId()
  const at = now()
  sql.run(
    `INSERT INTO skills (id, name, source, skill_id, status, added_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, 'requested', ?, ?, ?)`,
    id,
    skillId,
    source,
    skillId,
    actor,
    at,
    at,
  )
  return id
}

/**
 * A skill a person asks for by hand: the one the library has, or a new one for the loop to fetch. Asking again for one
 * that couldn't be fetched drops its `error`, so the loop tries it again; for one that was, it has the loop look for a
 * newer version, if that is due.
 */
export function requestSkill(source: string, skillId: string, actor: string): { skill: SkillDetail; created: boolean } {
  requirePerson(actor, 'add a skill by hand')
  const existing = findRow(source, skillId)
  if (existing?.status === 'requested' && existing.error !== null) {
    updateRow('skills', existing.id, { error: null, updated_at: now() })
  } else if (existing && !existing.update_requested_at && canCheckSkill(toSkill(existing))) {
    updateRow('skills', existing.id, { update_requested_at: now(), updated_at: now() })
    touchSkillBoards(existing.id)
  }
  return { skill: getSkill(existing?.id ?? insertSkill(source, skillId, actor)), created: !existing }
}

/**
 * A skill the loop scanned. One the library already has keeps its record as it is, whatever the report says. Either
 * way the ticket it was found for gets it, if it is active.
 */
export function reportSkill(input: ReportSkillInput, actor: string): { skill: SkillDetail; created: boolean } {
  const ticket = input.ticketId === undefined ? null : getTicket(input.ticketId)
  const existing = findRow(input.source, input.skillId)
  const id = existing?.id ?? insertSkill(input.source, input.skillId, actor)
  if (!existing) {
    const decided = decideSkill({ scan: input.scan, contentHash: input.contentHash, disabled: false, allowed: null })
    updateRow('skills', id, {
      ...scannedFields(input, decided),
      ...fetchedFields(input.ref),
      installs: input.installs,
    })
  }
  if (ticket) {
    touchBoard(ticket.boardId)
    if (getRow(id).status === 'active') insertLink(ticket.id, id, input.query, input.origin)
  }
  return { skill: getSkill(id), created: !existing }
}

/** A person turns a skill off or on, uses a held one anyway, or asks for another scan or a look for a newer version. */
export function changeSkill(id: string, input: ChangeSkillInput, actor: string): SkillDetail {
  requirePerson(actor, 'turn a skill off or on, use a held one anyway, or ask for a rescan or an update')
  const row = getRow(id)
  if ('rescan' in input) {
    updateRow('skills', id, { rescan_requested_at: now(), error: null })
  } else if ('checkUpdate' in input) {
    requireCheckable(row)
    if (!canCheckSkill(toSkill(row))) {
      throw conflict(
        'checked_recently',
        `This skill was checked for a newer version in the last ${SKILL_CHECK_HOURS} hours`,
        { checkedAt: row.checked_at },
      )
    }
    updateRow('skills', id, { update_requested_at: now() })
  } else {
    if ('allow' in input && row.status !== 'held') {
      throw conflict('skill_not_held', `Only a held skill can be used anyway; this one is ${row.status}`, {
        status: row.status,
      })
    }
    const disabled = 'enabled' in input ? !input.enabled : false
    const allowedBy = 'allow' in input ? actor : row.allowed_by
    const decided = decideSkill({
      scan: toSkill(row).scan,
      contentHash: row.content_hash,
      disabled,
      allowed: allowedBy === null ? null : { by: allowedBy, contentHash: row.content_hash },
    })
    updateRow('skills', id, { disabled, status: decided.status, allowed_by: decided.allowedBy })
  }
  updateRow('skills', id, { updated_at: now() })
  touchSkillBoards(id)
  return getSkill(id)
}

/**
 * What the loop made of a skill that was waiting for a scan: a requested one, or one a person wants rescanned. Also the
 * scan of an active one that a loop fetched for a run and found not to be what the library says, so that it is decided
 * again. And that of a held one whose deep scan didn't finish, which a loop tries again by itself.
 */
export function recordScan(id: string, result: ScanResult | { error: string }): SkillDetail {
  const row = getRow(id)
  const again = row.status === 'active' || (row.status === 'held' && Boolean(toSkill(row).scan?.error))
  const unasked = again && !('error' in result)
  if (row.status !== 'requested' && !row.rescan_requested_at && !unasked) {
    throw conflict('no_scan_requested', `Nobody asked for a scan of this skill, which is ${row.status}`, {
      status: row.status,
    })
  }
  if ('error' in result) {
    // Its content and scan stay those of the last one that worked, so its status does too.
    updateRow('skills', id, { error: result.error })
  } else {
    const decided = decideSkill({
      scan: result.scan,
      contentHash: result.contentHash,
      disabled: row.disabled === 1,
      allowed: row.allowed_by === null ? null : { by: row.allowed_by, contentHash: row.content_hash },
    })
    updateRow('skills', id, {
      ...scannedFields(result, decided),
      ...(row.ref === null ? fetchedFields(result.ref) : {}),
      error: null,
    })
  }
  updateRow('skills', id, { rescan_requested_at: null, updated_at: now() })
  touchSkillBoards(id)
  return getSkill(id)
}

/** Only a skill that was fetched has a newer version, and a blocked one stays blocked. */
function requireCheckable({ status, ref }: SkillRow) {
  if (ref === null || status === 'blocked') {
    const why = ref === null ? 'has not been fetched yet' : 'is blocked'
    throw conflict('skill_not_checkable', `There is no newer version to look for: this skill ${why}`, { status })
  }
}

/**
 * What a loop found when it looked for a newer version of a skill. One whose scan is a complete `SAFE` replaces the
 * skill's content, for every board and with nobody asked, and its status is decided again. Any other is only noted: the
 * skill stays as it is.
 */
export function recordCheck(id: string, result: SkillCheckResult): SkillDetail {
  const row = getRow(id)
  requireCheckable(row)
  if ('checked' in result) {
    if ('error' in result.checked) {
      // Without the commit, so that the next check looks again.
      updateRow('skills', id, { error: result.checked.error })
    } else {
      const { remoteHead } = result.checked
      // In a repository that moved on, the newest version is now the one the library has, so none is skipped.
      const moved = remoteHead !== row.remote_head
      updateRow('skills', id, { remote_head: remoteHead, error: null, ...(moved ? { skipped_update: null } : {}) })
    }
  } else if ('skippedUpdate' in result) {
    updateRow('skills', id, {
      remote_head: result.remoteHead,
      skipped_update: JSON.stringify(result.skippedUpdate),
      error: null,
    })
  } else {
    const { verdict, complete } = result.scan
    if (verdict !== 'SAFE' || !complete) {
      throw conflict('update_not_safe', 'A newer version only replaces a skill when its scan is a complete SAFE', {
        verdict,
        complete,
      })
    }
    const decided = decideSkill({
      scan: result.scan,
      contentHash: result.contentHash,
      disabled: row.disabled === 1,
      allowed: row.allowed_by === null ? null : { by: row.allowed_by, contentHash: row.content_hash },
    })
    updateRow('skills', id, {
      ...scannedFields(result, decided),
      remote_head: result.remoteHead,
      replaced_at: now(),
      skipped_update: null,
      rescan_requested_at: null,
      error: null,
    })
  }
  updateRow('skills', id, { checked_at: now(), update_requested_at: null, updated_at: now() })
  touchSkillBoards(id)
  return getSkill(id)
}

export function deleteSkill(id: string, actor: string) {
  requirePerson(actor, 'delete a skill')
  getRow(id)
  touchSkillBoards(id)
  sql.run('DELETE FROM skills WHERE id = ?', id)
}

/** Gives the ticket the skill, unless it has it already. Returns whether it is new to it. */
const insertLink = (ticketId: string, skillId: string, query: string | null, origin: SkillOrigin) =>
  sql.run(
    `INSERT INTO ticket_skills (ticket_id, skill_id, query, origin, created_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT DO NOTHING`,
    ticketId,
    skillId,
    query,
    origin,
    now(),
  ).changes > 0

/** The skills a ticket got, in the order it got them; only those its runs may use with `onlyUsable`. */
export function listTicketSkills(ticketId: string, { onlyUsable = false } = {}): TicketSkill[] {
  getTicket(ticketId)
  return sql
    .all<SkillRow & { link_query: string | null; link_origin: SkillOrigin; linked_at: string }>(
      `SELECT s.*, ts.query AS link_query, ts.origin AS link_origin, ts.created_at AS linked_at
       FROM ticket_skills ts JOIN skills s ON s.id = ts.skill_id
       WHERE ts.ticket_id = ? ORDER BY ts.created_at, ts.rowid`,
      ticketId,
    )
    .map((row) => ({
      ...toSkill(row),
      query: row.link_query,
      origin: row.link_origin,
      linkedAt: row.linked_at,
      usable: usable(ticketId, row.id),
    }))
    .filter((skill) => skill.usable || !onlyUsable)
}

export function linkSkill(ticketId: string, input: LinkSkillInput): { skill: TicketSkill; created: boolean } {
  const ticket = getTicket(ticketId)
  const { status } = getRow(input.skill)
  if (status !== 'active') {
    throw conflict('skill_not_active', `Only an active skill can be used; this one is ${status}`, { status })
  }
  touchBoard(ticket.boardId)
  const created = insertLink(ticketId, input.skill, input.query, input.origin)
  return { skill: listTicketSkills(ticketId).find(({ id }) => id === input.skill)!, created }
}

function insertSearch(
  ticket: { id: string; boardId: string },
  search: Omit<SkillSearch, 'id' | 'boardId' | 'ticketId' | 'createdAt' | 'doneAt'>,
): SkillSearch {
  touchBoard(ticket.boardId)
  const id = newId()
  const at = now()
  sql.run(
    `INSERT INTO skill_searches (id, board_id, ticket_id, query, reason, origin, status, results, picked, outcome,
       created_at, done_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    id,
    ticket.boardId,
    ticket.id,
    search.query,
    search.reason,
    search.origin,
    search.status,
    search.results,
    search.picked,
    search.outcome,
    at,
    search.status === 'done' ? at : null,
  )
  return getSearch(id)
}

function getSearch(id: string): SkillSearch {
  const row = sql.get<SearchRow>('SELECT * FROM skill_searches WHERE id = ?', id)
  if (!row) throw notFound('Skill search', id)
  return toSearch(row)
}

/** A search the loop made for a ticket, over already. */
export function recordSkillSearch(input: RecordSkillSearch): SkillSearch {
  const { ticketId, ...search } = input
  const ticket = getTicket(ticketId)
  if (input.picked) getRow(input.picked)
  return insertSearch(ticket, { ...search, origin: 'ticket', status: 'done' })
}

/**
 * The newest search for a query, on any board, that looked for it and took nothing in the last `VAIN_SEARCH_DAYS` days.
 * Not one that says nothing about the query: it failed, or wasn't made. The loop words those so (`search_skill`,
 * `find_skills` and `serve_asked` in scripts/agent-loop/skills.sh, and `pick_skills`, which has the same rule).
 */
const vainSearch = (query: string) =>
  sql.get<{ outcome: string }>(
    `SELECT outcome FROM skill_searches
     WHERE query = ? COLLATE NOCASE AND status = 'done' AND picked IS NULL AND done_at >= ?
       AND outcome NOT LIKE 'failed%' AND outcome NOT LIKE 'not searched%' AND outcome NOT LIKE 'not looked for%'
     ORDER BY done_at DESC, rowid DESC`,
    query,
    new Date(Date.now() - VAIN_SEARCH_DAYS * 24 * 60 * 60 * 1000).toISOString(),
  )

/**
 * A run asks for a skill while it works on its ticket: a search for the loop to make once the run ends. It is over at
 * once when the same query was searched in vain lately.
 */
export function askForSkill(ticketId: string, { query, reason }: AskForSkillInput, actor: string): SkillSearch {
  const ticket = getTicket(ticketId)
  if (!ticket.assignee || !isAgentOf(ticket.assignee, actor)) {
    const holder = ticket.assignee ? `it is assigned to "${ticket.assignee}", not "${actor}"` : 'nobody is assigned'
    throw new HttpError(403, 'not_assignee', `Only the agent a ticket is assigned to can ask for a skill: ${holder}`)
  }
  const column = getColumn(ticket.columnId).name
  if (column.toLowerCase() !== IN_PROGRESS_COLUMN) {
    throw new HttpError(
      403,
      'not_in_progress',
      `A skill can only be asked for while the ticket is in progress, not in "${column}"`,
    )
  }
  if (!getBoard(ticket.boardId).agentFindSkills) {
    throw conflict('skills_off', 'This board does not find skills for its tickets: carry on without one')
  }
  const { asked } = sql.get<{ asked: number }>(
    `SELECT count(*) AS asked FROM skill_searches WHERE ticket_id = ? AND origin = 'agent'`,
    ticket.id,
  )!
  if (asked >= MAX_ASKED_SEARCHES) {
    throw conflict(
      'skill_search_limit',
      `A ticket can ask for a skill ${MAX_ASKED_SEARCHES} times, and this one has: carry on without one`,
    )
  }
  const vain = vainSearch(query)
  return insertSearch(ticket, {
    query,
    reason,
    origin: 'agent',
    status: vain ? 'done' : 'open',
    results: 0,
    picked: null,
    // Worded as one that wasn't made, so that the days count from the search itself.
    outcome: vain ? `not searched again, as nothing was found before: ${vain.outcome}`.slice(0, 1000) : '',
  })
}

/** What the loop made of an open search. */
export function closeSkillSearch(id: string, { results, picked, outcome }: CloseSkillSearchInput): SkillSearch {
  const search = getSearch(id)
  if (search.status !== 'open') throw conflict('search_done', 'This search is over already')
  if (picked) getRow(picked)
  updateRow('skill_searches', id, { status: 'done', results, picked, outcome, done_at: now() })
  touchBoard(search.boardId)
  return getSearch(id)
}

/** Searches, newest first. `query` matches the whole of it, whatever its case. */
export function listSkillSearches(filter: {
  board?: string
  ticket?: string
  query?: string
  status?: SkillSearchStatus
}): SkillSearch[] {
  if (filter.board) getBoard(filter.board)
  if (filter.ticket) getTicket(filter.ticket)
  return sql
    .all<SearchRow>(
      `SELECT * FROM skill_searches
       WHERE (?1 IS NULL OR board_id = ?1) AND (?2 IS NULL OR ticket_id = ?2)
         AND (?3 IS NULL OR query = ?3 COLLATE NOCASE) AND (?4 IS NULL OR status = ?4)
       ORDER BY created_at DESC, rowid DESC`,
      filter.board ?? null,
      filter.ticket ?? null,
      filter.query ?? null,
      filter.status ?? null,
    )
    .map(toSearch)
}
