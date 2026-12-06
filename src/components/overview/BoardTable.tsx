import { BotIcon } from 'lucide-react'
import { Link } from 'wouter'
import type { BoardDiskUsage, OverviewBoard } from '@shared/domain'
import { COST_NOTE, formatBytes, formatCost, formatRelative, formatTokens } from '@/lib/format'
import { diskBytes } from '@/lib/overview'
import { RelativeTime } from '@/components/common/RelativeTime'

/** Current counts. */
const NOW = [
  ['open', 'Open'],
  ['working', 'Working'],
  ['review', 'In review'],
] as const

/** Counts over the overview's range; tokens and cost follow them. */
const IN_RANGE = [
  ['completed', 'Completed'],
  ['events', 'Events'],
] as const

const COUNTS = [...NOW, ...IN_RANGE]

/** What a board's disk space is made of, for its cell's tooltip. */
function diskDetail({ attachments, agent }: BoardDiskUsage) {
  const lines = agent
    ? [
        `Clone: ${formatBytes(agent.repo)}`,
        `Worktrees: ${formatBytes(agent.worktrees)}`,
        `Agent state and scratch files: ${formatBytes(agent.state)}`,
      ]
    : ['Agent folder: not measured']
  lines.push(`Attachments: ${formatBytes(attachments)}`)
  if (agent) lines.push(`Measured ${formatRelative(agent.measuredAt)}`)
  return lines.join('\n')
}

/** The boards with their current tickets and, over the last `days` days, their work, tokens and cost. */
export function BoardTable({ boards, days }: { boards: OverviewBoard[]; days: number }) {
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-[13px]">
        <thead className="text-xs text-muted-foreground">
          <tr>
            <td className="sticky left-0 bg-card sm:static sm:bg-transparent" />
            <th scope="colgroup" colSpan={NOW.length} className="px-3 pt-2 font-medium" title="Tickets as they are now">
              <span className="block border-b pb-1 text-center">Now</span>
            </th>
            <th
              scope="colgroup"
              colSpan={IN_RANGE.length + 2}
              className="px-3 pt-2 font-medium whitespace-nowrap"
              title={`Totals over the last ${days} days`}
            >
              <span className="block border-b pb-1 text-center">Last {days} days</span>
            </th>
            <td colSpan={2} />
          </tr>
          <tr className="border-b">
            <th
              scope="col"
              className="sticky left-0 bg-card px-3 py-2 text-left font-medium sm:static sm:bg-transparent"
            >
              Board
            </th>
            {COUNTS.map(([key, label]) => (
              <th key={key} scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
                {label}
              </th>
            ))}
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
              Tokens
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap" title={COST_NOTE}>
              Cost (est.)
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
              Disk
            </th>
            <th scope="col" className="px-3 py-2 text-right font-medium whitespace-nowrap">
              Last activity
            </th>
          </tr>
        </thead>
        <tbody>
          {boards.map((board) => (
            <tr key={board.id} className="border-b last:border-0 hover:bg-muted/50">
              <th
                scope="row"
                className="sticky left-0 bg-card px-3 py-2 text-left font-medium sm:static sm:bg-transparent"
              >
                <Link href={`/b/${board.id}`} className="inline-flex items-center gap-1.5 hover:underline">
                  {board.name}
                  {board.agentEnabled && (
                    <BotIcon
                      className="size-3.5 text-muted-foreground"
                      aria-label={`Agent on (${board.agentName ?? 'claude'})`}
                    />
                  )}
                </Link>
              </th>
              {COUNTS.map(([key]) => (
                <td key={key} className="px-3 py-2 text-right tabular-nums">
                  {board[key] || <span className="text-muted-foreground/60">0</span>}
                </td>
              ))}
              <td className="px-3 py-2 text-right tabular-nums" title={`${board.tokens.toLocaleString()} tokens`}>
                {board.tokens ? formatTokens(board.tokens) : <span className="text-muted-foreground/60">0</span>}
              </td>
              <td className="px-3 py-2 text-right tabular-nums" title={COST_NOTE}>
                {board.costUsd === null ? (
                  <span className="text-muted-foreground/60">—</span>
                ) : (
                  formatCost(board.costUsd)
                )}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap tabular-nums" title={diskDetail(board.disk)}>
                {diskBytes(board.disk) ? (
                  formatBytes(diskBytes(board.disk))
                ) : (
                  <span className="text-muted-foreground/60">0</span>
                )}
              </td>
              <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">
                {board.lastActivityAt ? <RelativeTime iso={board.lastActivityAt} /> : '—'}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
