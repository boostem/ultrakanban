import {
  type BoardSummary,
  JEV_DEFAULTS,
  ROUTING_MIN_FINISHED,
  type RoutedSource,
  type RoutingComparison,
} from '@shared/domain'
import { combineSettings, type Setting } from '@shared/routing'
import { formatCost, formatTokens } from './format.ts'

export const ROUTING_LABELS: Record<RoutedSource, string> = {
  jev: 'Jev',
  history: 'Similar-tickets suggestion',
  default: 'Board default',
}

/** A cost in the comparison's unit: dollars, or tokens weighted by kind when runs reported no cost. */
export const formatRoutingCost = ({ unit }: Pick<RoutingComparison, 'unit'>, value: number) =>
  unit === 'usd' ? formatCost(value) : `${formatTokens(value)} tokens`

/** What the comparison says so far, in one sentence. */
export function routingVerdict(comparison: RoutingComparison) {
  const { sources, verdict } = comparison
  if (!sources.some((source) => source.tickets)) {
    return 'No ticket claimed since routing was recorded has been finished or given up on yet.'
  }
  const best = sources.find((source) => source.source === verdict)
  if (!best || best.costPerFinished === null) {
    return sources.length < 2
      ? 'Only the board default has routed tickets so far: nothing to compare it with.'
      : `No verdict until each source has ${ROUTING_MIN_FINISHED} finished tickets.`
  }
  const others = sources
    .filter((source) => source !== best && source.costPerFinished !== null)
    .map((source) => `${formatRoutingCost(comparison, source.costPerFinished!)} for ${ROUTING_LABELS[source.source]}`)
  return `${ROUTING_LABELS[best.source]} costs the least per finished ticket: ${formatRoutingCost(
    comparison,
    best.costPerFinished,
  )}, against ${others.join(' and ')}.`
}

/** Each source's cost per finished ticket in a line, e.g. `Jev $0.15 · Board default $1.00`; null with none yet. */
export function routingCosts(comparison: RoutingComparison) {
  const costs = comparison.sources.flatMap((source) =>
    source.costPerFinished === null
      ? []
      : [`${ROUTING_LABELS[source.source]} ${formatRoutingCost(comparison, source.costPerFinished)}`],
  )
  return costs.length ? costs.join(' · ') : null
}

/** Where the suggested setting comes from: the similar-tickets suggestion or Jev. */
export type SuggestionSource = 'history' | 'jev'

/**
 * Which suggestion to offer when the similar-tickets one (`history`) and Jev's may both be there, by the board's
 * `jevCombine` as claims are routed: `jev-only` offers Jev's, `jev-first` Jev's when its confidence reaches the
 * board's threshold (else the similar-tickets one), and `higher` / `lower` the more or the less capable model and effort
 * of the two. With only one of them, that one; null with neither.
 */
export function chooseSuggestion(
  board: Pick<BoardSummary, 'jevCombine' | 'jevThreshold'>,
  history: Setting | null,
  jev: (Setting & { confidence: number }) | null,
): (Setting & { source: SuggestionSource }) | null {
  const fromJev = (pick: Setting) => ({ model: pick.model, effort: pick.effort, source: 'jev' as const })
  const fromHistory = (pick: Setting) => ({ model: pick.model, effort: pick.effort, source: 'history' as const })
  if (!jev) return history && fromHistory(history)
  if (!history) return fromJev(jev)
  const combine = board.jevCombine ?? JEV_DEFAULTS.combine
  if (combine === 'jev-only') return fromJev(jev)
  if (combine === 'jev-first') {
    return jev.confidence >= (board.jevThreshold ?? JEV_DEFAULTS.threshold) ? fromJev(jev) : fromHistory(history)
  }
  const { model, effort, fromHistory: historyWins } = combineSettings(jev, history, combine === 'higher')
  return { model, effort, source: historyWins ? 'history' : 'jev' }
}
