import { RUN_RECORDS_KEPT, type RunOutcome, type RunRecord, type RunStep } from '../../shared/domain.ts'
import type { RecordRun } from '../../shared/schemas.ts'
import { now, sql, touchBoard } from '../db.ts'
import { getTicket } from './tickets.ts'

interface RunRow {
  id: number
  ticket_id: string
  agent: string
  outcome: RunOutcome
  exit_code: number | null
  duration_ms: number | null
  turns: number | null
  tokens: number | null
  cost_usd: number | null
  api_key: number
  message: string
  steps: string
  omitted_after: number | null
  omitted_count: number | null
  skills_offered: number | null
  created_at: string
}

const toRun = (row: RunRow, skills: RunRecord['skills']): RunRecord => ({
  id: row.id,
  ticketId: row.ticket_id,
  agent: row.agent,
  outcome: row.outcome,
  exitCode: row.exit_code,
  durationMs: row.duration_ms,
  turns: row.turns,
  tokens: row.tokens,
  costUsd: row.cost_usd,
  apiKey: row.api_key === 1,
  message: row.message,
  steps: JSON.parse(row.steps) as RunStep[],
  omittedSteps:
    row.omitted_after !== null && row.omitted_count ? { after: row.omitted_after, count: row.omitted_count } : null,
  skills,
  skillsOffered: row.skills_offered,
  createdAt: row.created_at,
})

/** The skills each of the ticket's runs read, by the run's id, in the order the run sent them. */
function runSkills(ticketId: string): Map<number, RunRecord['skills']> {
  const rows = sql.all<{ run_id: number; id: string; name: string }>(
    `SELECT rs.run_id, s.id, s.name FROM run_skills rs JOIN skills s ON s.id = rs.skill_id
     WHERE rs.ticket_id = ? ORDER BY rs.run_id, rs.rowid`,
    ticketId,
  )
  const byRun = new Map<number, RunRecord['skills']>()
  for (const { run_id, ...skill } of rows) byRun.set(run_id, [...(byRun.get(run_id) ?? []), skill])
  return byRun
}

/** The ticket's latest run records, newest first. */
export function listRuns(ticketId: string, limit: number): RunRecord[] {
  getTicket(ticketId)
  const skills = runSkills(ticketId)
  return sql
    .all<RunRow>('SELECT * FROM run_records WHERE ticket_id = ? ORDER BY id DESC LIMIT ?', ticketId, limit)
    .map((row) => toRun(row, skills.get(row.id) ?? []))
}

/**
 * Records what an agent run on the ticket did and how it ended, and deletes the ticket's records beyond the newest
 * `RUN_RECORDS_KEPT`, so a ticket that is retried for days doesn't pile them up. Boards are told, so the ticket's
 * activity shows it.
 */
export function recordRun(ticketId: string, input: RecordRun): RunRecord {
  const ticket = getTicket(ticketId)
  touchBoard(ticket.boardId)
  const at = now()
  const { lastInsertRowid } = sql.run(
    `INSERT INTO run_records
       (ticket_id, agent, outcome, exit_code, duration_ms, turns, tokens, cost_usd, api_key, message, steps,
        omitted_after, omitted_count, skills_offered, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ticket.id,
    input.agent,
    input.outcome,
    input.exitCode,
    input.durationMs,
    input.turns,
    input.tokens,
    input.costUsd,
    input.apiKey ? 1 : 0,
    input.message,
    JSON.stringify(input.steps),
    input.omittedSteps?.after ?? null,
    input.omittedSteps?.count ?? null,
    input.skillsOffered,
    at,
  )
  // Only ids the library has: one deleted while the run went on, or made up, is no reason to lose the record.
  for (const skillId of input.skills) {
    sql.run(
      `INSERT INTO run_skills (run_id, ticket_id, skill_id, created_at) SELECT ?, ?, id, ? FROM skills WHERE id = ?
       ON CONFLICT DO NOTHING`,
      lastInsertRowid,
      ticket.id,
      at,
      skillId,
    )
  }
  sql.run(
    `DELETE FROM run_records WHERE ticket_id = ?
       AND id NOT IN (SELECT id FROM run_records WHERE ticket_id = ? ORDER BY id DESC LIMIT ?)`,
    ticket.id,
    ticket.id,
    RUN_RECORDS_KEPT,
  )
  return toRun(
    sql.get<RunRow>('SELECT * FROM run_records WHERE id = ?', lastInsertRowid)!,
    runSkills(ticket.id).get(Number(lastInsertRowid)) ?? [],
  )
}
