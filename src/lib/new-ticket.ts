/** What the create dialog's forms share about the ticket they file. */
import { AGENT_DEFAULTS, type Column, isClaudeModel, type Tag, type TicketTemplate, TODO_COLUMN } from '@shared/domain'

/** Where a ticket for the agent goes: the column it claims from, else the board's first. */
export const todoColumn = <T extends Pick<Column, 'name'>>(columns: readonly T[]) =>
  columns.find((column) => column.name.toLowerCase() === TODO_COLUMN) ?? columns[0]

/**
 * The model a template's ticket starts with. The templates' models are Claude's, which a board's agent on another model
 * (through an endpoint) can't run, so there it is the board's default (null).
 */
export const templateModel = (template: Pick<TicketTemplate, 'agentModel'>, boardModel: string | null) =>
  isClaudeModel(boardModel ?? AGENT_DEFAULTS.model) ? template.agentModel : null

/**
 * The ids of the board's tags with these names, matched case-insensitively and created when missing. A tag that
 * couldn't be created is left out.
 */
export async function tagIdsFor(
  names: readonly string[],
  tags: readonly Tag[],
  createTag: (input: { name: string }) => Promise<Tag | undefined>,
) {
  const ids: string[] = []
  for (const name of names) {
    const existing = tags.find((tag) => tag.name.toLowerCase() === name.toLowerCase())
    const tag = existing ?? (await createTag({ name }))
    if (tag) ids.push(tag.id)
  }
  return ids
}
