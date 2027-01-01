import { Link } from 'wouter'
import type { SkillSearch, SkillSummary, Ticket } from '@shared/domain'
import { RelativeTime } from '@/components/common/RelativeTime'
import { ticketRef } from '@/lib/format'
import { searchResult } from '@/lib/skills'

/** What a board's tickets searched for, and what came of it. */
export function SkillSearches({
  searches,
  library,
  tickets,
  onNavigate,
}: {
  searches: SkillSearch[]
  library: SkillSummary[]
  /** The board's tickets, to name those the searches were made for. */
  tickets: Ticket[]
  onNavigate?: () => void
}) {
  if (!searches.length) return <p className="py-2 text-xs text-muted-foreground">No searches yet.</p>
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] divide-y">
      {searches.map((search) => {
        const ticket = tickets.find((other) => other.id === search.ticketId)
        return (
          <li key={search.id} className="grid grid-cols-[minmax(0,1fr)] gap-0.5 py-2 text-xs">
            <p className="flex items-baseline gap-2">
              <span className="min-w-0 font-medium break-words">{search.query}</span>
              <span className="ml-auto shrink-0 text-muted-foreground">
                <RelativeTime iso={search.createdAt} />
              </span>
            </p>
            {ticket ? (
              <Link
                href={`/b/${search.boardId}?ticket=${ticket.id}`}
                onClick={onNavigate}
                className="truncate text-muted-foreground underline-offset-2 hover:underline"
              >
                {ticketRef(ticket.number)} {ticket.title}
              </Link>
            ) : (
              <span className="text-muted-foreground">A deleted ticket</span>
            )}
            {search.origin === 'agent' && (
              <p className="break-words text-muted-foreground">
                asked by the agent{search.reason && `: ${search.reason}`}
              </p>
            )}
            <p className="break-words">
              {searchResult(search, library)}
              {search.outcome && <span className="text-muted-foreground">: {search.outcome}</span>}
            </p>
          </li>
        )
      })}
    </ul>
  )
}
