import type { ReactNode } from 'react'
import type { RoutingComparison, RoutingSourceStats } from '@shared/domain'
import { formatCost } from '@/lib/format'
import { saved, savedShare, type Savings, type SavingsSource, type SavingsTotals } from '@/lib/overview'
import { formatRoutingCost, ROUTING_LABELS } from '@/lib/routing'

const SOURCES: { source: SavingsSource; label: string; detail: string }[] = [
  { source: 'default', label: ROUTING_LABELS.default, detail: 'The board’s default model and effort' },
  { source: 'history', label: ROUTING_LABELS.history, detail: 'Picked from how similar tickets went' },
  { source: 'ticket', label: 'Set by hand', detail: 'A model and effort set on the ticket' },
  { source: 'jev', label: ROUTING_LABELS.jev, detail: 'Runs at the setting Jev picked, and Jev’s own requests' },
  { source: 'unknown', label: 'Unknown', detail: 'Older runs, and runs without a ticket' },
]

const percent = (rate: number | null) => (rate === null ? '—' : `${Math.round(rate * 100)}%`)

const none = <span className="text-muted-foreground/60">—</span>

/** How a source's tickets were counted, for its finished count's tooltip. */
function countedDetail(source: RoutingSourceStats) {
  const lines = [
    `${source.worked} worked at the setting it picked`,
    `${source.tickets - source.worked} counted at the board's average for its pick`,
  ]
  if (source.source !== 'default') lines.push(`${source.picked} picked by it, the rest by the source it falls back to`)
  if (source.unmeasured) lines.push(`${source.unmeasured} left out: too few tickets decided at its pick`)
  return lines.join('\n')
}

interface RowData {
  key: string
  label: string
  detail?: string
  cheapest?: boolean
  totals: SavingsTotals
  stats?: RoutingSourceStats
  total?: boolean
}

/** A row's cells, as [heading, value, second line, tooltip], shared by the table and the narrow-screen cards. */
function cells({ totals, stats }: RowData, routing: RoutingComparison) {
  const cell = (heading: string, value: ReactNode, sub?: ReactNode, title?: string) => ({ heading, value, sub, title })
  return [
    cell('Runs', totals.runs),
    cell(
      'Spent',
      formatCost(totals.actualUsd),
      undefined,
      totals.jevUsd > 0 ? `${formatCost(totals.jevUsd)} of it on Jev` : undefined,
    ),
    cell('On Opus', formatCost(totals.opusUsd)),
    cell('Saved', formatCost(saved(totals)), savedShare(totals), 'Share of the Opus cost saved'),
    cell(
      'Finished',
      stats ? stats.finished : none,
      stats && `of ${stats.tickets} · ${percent(stats.successRate)}`,
      stats && `Finished of the decided tickets counted, and the success rate\n${countedDetail(stats)}`,
    ),
    cell(
      'Per finished ticket',
      stats?.costPerFinished == null ? none : formatRoutingCost(routing, stats.costPerFinished),
      undefined,
      'Cost divided by success rate',
    ),
  ]
}

function Label({ row }: { row: RowData }) {
  return (
    <>
      {row.label}
      {row.cheapest && <span className="ml-1.5 text-xs font-normal text-muted-foreground">cheapest</span>}
      {row.detail && <span className="block text-xs font-normal text-muted-foreground">{row.detail}</span>}
    </>
  )
}

/**
 * Each routing source's runs in the range against the same tokens on Opus, next to its cost per finished ticket on
 * all tickets claimed since routing was recorded (Jev's picks, dry run or not, the similar-tickets suggestion and the
 * board default). A table on wide screens, a card per source on narrow ones.
 */
export function RoutingTable({
  savings,
  routing,
  showJev = true,
}: {
  savings: Savings
  routing: RoutingComparison
  showJev?: boolean
}) {
  const rows: RowData[] = [
    ...SOURCES.filter(({ source }) => showJev || source !== 'jev').map(({ source, label, detail }) => ({
      key: source,
      label,
      detail,
      cheapest: routing.verdict === source,
      totals: savings.bySource[source],
      stats: routing.sources.find((stats) => stats.source === source),
    })),
    { key: 'all', label: 'All', totals: savings.total, total: true },
  ]
  const headings = cells(rows[0], routing).map(({ heading }) => heading)
  return (
    <>
      <div className="hidden overflow-x-auto rounded-xl border bg-card sm:block">
        <table className="w-full text-[13px]">
          <thead className="text-xs text-muted-foreground">
            <tr className="border-b">
              <th scope="col" className="px-3 py-2 text-left font-medium">
                Routed by
              </th>
              {headings.map((heading) => (
                <th key={heading} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
                  {heading}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.key} className={row.total ? 'bg-muted/30 font-medium' : 'border-b hover:bg-muted/50'}>
                <th scope="row" className="px-3 py-2 text-left font-medium">
                  <Label row={row} />
                </th>
                {cells(row, routing).map(({ heading, value, sub, title }) => (
                  <td key={heading} className="px-3 py-2 text-right align-top tabular-nums" title={title}>
                    {value}
                    {sub && <span className="block text-xs font-normal text-muted-foreground">{sub}</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="grid gap-2 sm:hidden">
        {rows.map((row) => (
          <li key={row.key} className={`rounded-xl border p-3 text-[13px] ${row.total ? 'bg-muted/30' : 'bg-card'}`}>
            <div className="font-medium">
              <Label row={row} />
            </div>
            <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2">
              {cells(row, routing).map(({ heading, value, sub, title }) => (
                <div key={heading} title={title} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{heading}</dt>
                  <dd className="tabular-nums">
                    {value}
                    {sub && <span className="block text-xs text-muted-foreground">{sub}</span>}
                  </dd>
                </div>
              ))}
            </dl>
          </li>
        ))}
      </ul>
    </>
  )
}
