import { AGENT_EFFORTS, type AgentEffort } from './domain.ts'

/** Models from cheapest to dearest, for comparing two settings' models. */
export const MODEL_COST = ['haiku', 'sonnet', 'opus', 'fable']

/** Where a model stands in `MODEL_COST`, from its alias or a full name such as claude-opus-5-5; null when unknown. */
export const modelRank = (model: string) => {
  const rank = MODEL_COST.findIndex((alias) => model.toLowerCase().includes(alias))
  return rank < 0 ? null : rank
}

export type Setting = { model: string; effort: AgentEffort }

/**
 * Of Jev's setting and the history suggestion's, the more capable model and effort (`higher`) or the less capable ones,
 * each compared on its own, and whether the result counts as the history suggestion's: it comes from the source whose
 * model it takes (from Jev when they pick the same model and the same effort). A model that can't be ranked gives way
 * to Jev's.
 */
export function combineSettings(jev: Setting, history: Setting, higher: boolean) {
  const jevRank = modelRank(jev.model)
  const historyRank = modelRank(history.model)
  const better = (a: number, b: number) => (higher ? a > b : a < b)
  const historyModel =
    jev.model !== history.model && jevRank !== null && historyRank !== null && better(historyRank, jevRank)
  const historyEffort = better(AGENT_EFFORTS.indexOf(history.effort), AGENT_EFFORTS.indexOf(jev.effort))
  const model = historyModel ? history.model : jev.model
  const effort = historyEffort ? history.effort : jev.effort
  const fromHistory = model === jev.model ? model === history.model && historyEffort : true
  return { model, effort, fromHistory }
}
