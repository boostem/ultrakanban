import { Link } from 'wouter'
import type { SkillDetail } from '@shared/domain'
import { ticketRef } from '@/lib/format'

/** Tickets that got a skill, as links to them on their boards. */
export function SkillTickets({
  tickets,
  showBoard,
  onNavigate,
}: {
  tickets: SkillDetail['tickets']
  showBoard?: boolean
  /** Called as a link is followed, e.g. to close the dialog it is in. */
  onNavigate?: () => void
}) {
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5 text-xs">
      {tickets.map((ticket) => (
        <li key={ticket.id} className="flex min-w-0 gap-2">
          <Link
            href={`/b/${ticket.board.id}?ticket=${ticket.id}`}
            onClick={onNavigate}
            className="truncate underline-offset-2 hover:underline"
          >
            <span className="text-muted-foreground">{ticketRef(ticket.number)}</span> {ticket.title}
          </Link>
          {showBoard && <span className="shrink-0 text-muted-foreground">{ticket.board.name}</span>}
        </li>
      ))}
    </ul>
  )
}
