import { SparklesIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import {
  AGENT_DEFAULTS,
  type AgentEffort,
  type AgentSettingStats,
  JEV_DEFAULTS,
  type JevCombine,
  type JevSuggestion,
  type RoutingComparison,
} from '@shared/domain'
import { parseChecklist } from '@shared/checklist'
import type { JevSuggestionInput } from '@shared/schemas'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useSetup } from '@/hooks/queries'
import { api } from '@/lib/api'
import { formatCost, formatModel, formatTokens } from '@/lib/format'
import { chooseSuggestion, routingCosts, routingVerdict, type SuggestionSource } from '@/lib/routing'
import { cn } from '@/lib/utils'
import { useBoardContext } from '../board/board-context'

interface SuggestionChipProps {
  title: string
  description: string
  tagIds: string[]
  epicId: string | null
  agentModel: string | null
  agentEffort: AgentEffort | null
  onApply: (model: string, effort: AgentEffort) => void
  /**
   * Ask Jev by itself once the input stops changing (the new-ticket form). Off for existing tickets: each ask is a
   * billed call that sends the ticket's text to TypeSafe, so it waits for a click there.
   */
  autoAskJev: boolean
  /** Whether Jev may be asked at all (not once a ticket is past being worked). */
  canAskJev?: boolean
  /** Shown when there is nothing to suggest (e.g. in a property row, so it isn't left empty). */
  emptyText?: string
  /** Leave out the "Suggested:" prefix, where a label next to the chip already says it (a property row). */
  bare?: boolean
}

/** Jev is a paid call, so with `autoAskJev` wait this long after the input stops changing before asking by itself. */
const ASK_DELAY_MS = 3000

/** What Jev already answered, by board and input, so re-rendering or reopening a ticket doesn't ask again. */
const answered = new Map<string, JevSuggestion>()

/** Asks Jev about `request` (a `JevSuggestionInput` as JSON) and keeps its answer under `key`. */
async function askJev(boardId: string, request: string, key: string) {
  const result = await api.jevSuggestion(boardId, JSON.parse(request) as JevSuggestionInput)
  answered.set(key, result)
  return result
}

const SOURCE_LABELS: Record<SuggestionSource, string> = { history: 'similar tickets', jev: 'Jev' }

/** How the board's `jevCombine` chose between the two when they disagree, for the tooltip. */
const COMBINE_LABELS: Record<JevCombine, string> = {
  'jev-only': 'This board uses Jev only.',
  'jev-first': 'This board prefers Jev when it is confident enough, else similar tickets.',
  higher: 'This board takes the higher model and effort of the two.',
  lower: 'This board takes the lower model and effort of the two.',
}

const percent = (probability: number) => `${Math.round(probability * 100)}%`

/** The probabilities as `Sonnet 70% · Opus 20%`, likeliest first. */
const odds = (probabilities: Record<string, number>, label: (name: string) => string) =>
  Object.entries(probabilities)
    .sort((a, b) => b[1] - a[1])
    .map(([name, probability]) => `${label(name)} ${percent(probability)}`)
    .join(' · ')

const cost = (stats: Pick<AgentSettingStats, 'costUsd' | 'tokens'>) =>
  stats.costUsd !== null ? formatCost(stats.costUsd) : `${formatTokens(stats.tokens)} tokens`

/** What a finished ticket costs at the setting, as settings are compared: in dollars, else in weighted tokens. */
const costPerFinished = (stats: AgentSettingStats) =>
  stats.costPerFinishedUsd !== null
    ? formatCost(stats.costPerFinishedUsd)
    : `${formatTokens(stats.weightedTokensPerFinished ?? 0)} weighted tokens`

/** The similar-tickets suggestion for the ticket as written, asked for a moment after it stops changing. */
function useHistorySuggestion(boardId: string, title: string, description: string, tagIds: string[]) {
  const [result, setResult] = useState<{ suggestion: AgentSettingStats | null; routing: RoutingComparison | null }>({
    suggestion: null,
    routing: null,
  })
  const steps = parseChecklist(description).length
  const tagKey = tagIds.join(',')
  // Nothing to compare with before it has a title or tags.
  const described = !!title.trim() || !!tagKey

  useEffect(() => {
    if (!described) return
    let current = true
    const timer = setTimeout(() => {
      api
        .agentSuggestion(boardId, { title, tags: tagKey ? tagKey.split(',') : [], steps })
        .then((answer) => current && setResult({ suggestion: answer.suggestion, routing: answer.routing }))
        .catch(() => current && setResult({ suggestion: null, routing: null }))
    }, 400)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [boardId, described, title, tagKey, steps])

  return described ? result : { suggestion: null, routing: null }
}

/**
 * One chip suggesting a model and effort for a ticket: `Suggested: Sonnet · low`, with where it comes from. It takes
 * the free similar-tickets suggestion and, when the board routes with Jev and a TypeSafe key is set, Jev's pick (asked
 * by itself with `autoAskJev`, else on click), choosing between them by the board's `jevCombine` (see
 * `chooseSuggestion`). Its tooltip has both, with Jev's per-model probabilities. Clicking it sets the ticket's model and
 * effort; hidden when the ticket already runs at the suggested setting. Render it only on boards with agents.
 */
export function SuggestionChip({
  title,
  description,
  tagIds,
  epicId,
  agentModel,
  agentEffort,
  onApply,
  autoAskJev,
  canAskJev = true,
  emptyText,
  bare = false,
}: SuggestionChipProps) {
  const { detail } = useBoardContext()
  const board = detail.board
  const boardId = board.id
  const history = useHistorySuggestion(boardId, title, description, tagIds)

  const jevOn = !!useSetup().data?.typesafe.source && board.jevEnabled
  // What Jev is asked about, as JSON so the effect below only sees it change when its content does.
  const request = JSON.stringify({ title, description, tagIds, epicId } satisfies JevSuggestionInput)
  const key = `${boardId} ${request}`
  const [jevState, setJevState] = useState<{
    key: string
    asking: boolean
    suggestion: JevSuggestion | null
    failed: boolean
  }>({ key, asking: false, suggestion: null, failed: false })
  const autoAsk = autoAskJev && canAskJev && jevOn && !!title.trim()

  useEffect(() => {
    if (!autoAsk || answered.has(key)) return
    let current = true
    const timer = setTimeout(() => {
      setJevState({ key, asking: true, suggestion: null, failed: false })
      askJev(boardId, request, key)
        .then((result) => current && setJevState({ key, asking: false, suggestion: result, failed: false }))
        .catch(() => current && setJevState({ key, asking: false, suggestion: null, failed: true }))
    }, ASK_DELAY_MS)
    return () => {
      current = false
      clearTimeout(timer)
    }
  }, [autoAsk, key, boardId, request])

  // Jev's answer for the ticket as it is now when it was asked about before; else the last ask's, until asking again.
  const known = jevState.key === key ? undefined : answered.get(key)
  const jev = !jevOn
    ? { asking: false, suggestion: null, failed: false }
    : known
      ? { asking: false, suggestion: known, failed: false }
      : jevState

  const ask = async () => {
    setJevState({ key, asking: true, suggestion: null, failed: false })
    try {
      setJevState({ key, asking: false, suggestion: await askJev(boardId, request, key), failed: false })
    } catch {
      setJevState({ key, asking: false, suggestion: null, failed: true })
    }
  }

  const chosen = chooseSuggestion(board, history.suggestion, jev.suggestion)
  const model = agentModel ?? board.agentModel ?? AGENT_DEFAULTS.model
  const effort = agentEffort ?? board.agentEffort ?? AGENT_DEFAULTS.effort
  const differs = !!chosen && (chosen.model !== model || chosen.effort !== effort)
  const disagree =
    !!history.suggestion &&
    !!jev.suggestion &&
    (history.suggestion.model !== jev.suggestion.model || history.suggestion.effort !== jev.suggestion.effort)
  const same = (a: { model: string; effort: AgentEffort } | null) =>
    !!a && !!chosen && a.model === chosen.model && a.effort === chosen.effort
  // With `higher` / `lower` the model can come from one and the effort from the other.
  const source =
    chosen && disagree && !same(history.suggestion) && !same(jev.suggestion)
      ? 'Jev + similar tickets'
      : chosen && SOURCE_LABELS[chosen.source]
  // Asking is offered on click where it isn't automatic, and again after a failed automatic ask.
  const askable = jevOn && canAskJev && !jev.suggestion && (!autoAskJev || jev.failed)

  if (!differs && !askable && !jev.asking && !jev.failed) {
    return emptyText ? <span className="px-2 text-sm text-muted-foreground">{emptyText}</span> : null
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {chosen && differs && (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className={cn(
                'text-muted-foreground',
                bare && 'h-auto min-h-7 flex-wrap justify-start gap-x-1.5 py-1 text-left whitespace-normal',
              )}
              onClick={() => onApply(chosen.model, chosen.effort)}
            >
              <SparklesIcon />
              {!bare && 'Suggested: '}
              {formatModel(chosen.model)} · {chosen.effort}
              <span className={cn('text-xs opacity-70', bare && 'w-full pl-5')}>{source}</span>
            </Button>
          </TooltipTrigger>
          <TooltipContent className="max-w-sm flex-col items-stretch gap-1.5">
            {disagree && (
              <p className="font-medium">
                Similar tickets and Jev disagree. {COMBINE_LABELS[board.jevCombine ?? JEV_DEFAULTS.combine]} Click to
                use it.
              </p>
            )}
            {!disagree && <p>Click to use it.</p>}
            {history.suggestion && <HistoryDetails stats={history.suggestion} routing={history.routing} />}
            {jev.suggestion && <JevDetails suggestion={jev.suggestion} />}
          </TooltipContent>
        </Tooltip>
      )}
      {(askable || jev.asking) && (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          disabled={jev.asking || !title.trim()}
          onClick={ask}
        >
          {jev.asking ? 'Asking Jev…' : 'Ask Jev'}
        </Button>
      )}
      {jev.failed && <span className="text-xs text-destructive">Jev could not be asked.</span>}
    </span>
  )
}

function HistoryDetails({ stats, routing }: { stats: AgentSettingStats; routing: RoutingComparison | null }) {
  const costs = routing && routingCosts(routing)
  return (
    <div className="min-w-0">
      <p>
        Similar tickets: {formatModel(stats.model)} · {stats.effort}. {stats.finished} of {stats.tickets} similar{' '}
        {stats.tickets === 1 ? 'ticket' : 'tickets'} done at this setting, {costPerFinished(stats)} per finished ticket
        on average.
      </p>
      <ul>
        {stats.similar.map((ticket) => (
          <li key={ticket.id} className="truncate">
            #{ticket.number} {ticket.title} ({ticket.finished ? 'done' : 'not done'}, {cost(ticket)})
          </li>
        ))}
      </ul>
      {routing && costs && (
        <p>
          {routing.verdict
            ? routingVerdict(routing)
            : `Per finished ticket on this board: ${costs}. ${routingVerdict(routing)}`}
        </p>
      )}
    </div>
  )
}

function JevDetails({ suggestion }: { suggestion: JevSuggestion }) {
  return (
    <div className="tabular-nums">
      <p>
        Jev: {formatModel(suggestion.model)} · {suggestion.effort}, confidence {suggestion.confidence.toFixed(2)}.
      </p>
      <p>Model: {odds(suggestion.probabilities.model, formatModel)}</p>
      <p>Effort: {odds(suggestion.probabilities.effort, (n) => n)}</p>
      <p>Fully specified: {percent(suggestion.probabilities.fullySpecified)}</p>
    </div>
  )
}
