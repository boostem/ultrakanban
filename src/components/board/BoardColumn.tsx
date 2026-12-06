import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { PlusIcon } from 'lucide-react'
import { useRef, useState } from 'react'
import type { Column, Ticket } from '@shared/domain'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { useBoardContext } from './board-context'
import { ColumnHeader } from './ColumnHeader'
import { QuickAddTicket } from './QuickAddTicket'
import { SortableTicketCard } from './TicketCard'

/** Keeps tickets in place while dragging over a column whose order is determined by sorting. */
const staticStrategy = () => null

interface BoardColumnProps {
  column: Column
  ticketIds: string[]
  /** Whether the ticket being dragged would land in this column. */
  dropTarget?: boolean
  /** Whether tickets can be reordered by dragging (only in manual sort). */
  reorderable: boolean
  /** Whether a search or filter narrows the board, so the header counts the visible tickets. */
  filtered?: boolean
  showArchived?: boolean
  onOpenTicket: (ticketId: string) => void
  /** The epic quick-added tickets go in. */
  newTicketEpicId?: string | null
  /** Whether the current search or filters hide a ticket. */
  isHidden?: (ticket: Ticket) => boolean
}

export function BoardColumn({
  column,
  ticketIds,
  dropTarget,
  reorderable,
  filtered,
  showArchived,
  onOpenTicket,
  newTicketEpicId,
  isHidden,
}: BoardColumnProps) {
  const { detail, ticketsById } = useBoardContext()
  const [adding, setAdding] = useState(false)
  const listRef = useRef<HTMLDivElement>(null)
  const { setNodeRef, attributes, listeners, transform, transition, isDragging } = useSortable({
    id: column.id,
    data: { type: 'column' },
  })
  const columnTickets = detail.tickets.filter((ticket) => ticket.columnId === column.id)
  const ticketCount = columnTickets.length
  const archivedCount = columnTickets.filter((ticket) => ticket.archived).length
  // Nothing on a done ticket needs action any more, so its card shows only its number, avatar and title.
  const compact = column.id === (detail.board.doneColumnId ?? detail.columns.at(-1)?.id)

  const scrollToEnd = () => listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' })

  return (
    <section
      ref={setNodeRef}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      aria-label={column.name}
      className={cn(
        'flex max-h-full w-[calc(100vw-3rem)] shrink-0 snap-center flex-col rounded-xl bg-muted/60 transition-shadow sm:w-auto sm:min-w-72 sm:max-w-md sm:flex-1 sm:shrink-0 dark:bg-muted/35',
        isDragging && 'opacity-50',
        dropTarget && 'ring-2 ring-primary/25',
      )}
    >
      <ColumnHeader
        column={column}
        ticketCount={ticketCount}
        archivedCount={archivedCount}
        visibleCount={filtered ? ticketIds.length : undefined}
        showArchived={showArchived}
        onAddTicket={() => {
          setAdding(true)
          requestAnimationFrame(scrollToEnd)
        }}
        handleProps={{ ...attributes, ...listeners }}
      />
      <div ref={listRef} className="flex min-h-12 flex-1 flex-col gap-2 overflow-y-auto overscroll-contain px-2 pb-2">
        <SortableContext items={ticketIds} strategy={reorderable ? verticalListSortingStrategy : staticStrategy}>
          {ticketIds.map((ticketId) => {
            const ticket = ticketsById.get(ticketId)
            return (
              ticket && (
                <SortableTicketCard
                  key={ticketId}
                  ticket={ticket}
                  columnId={column.id}
                  onOpen={onOpenTicket}
                  compact={compact}
                />
              )
            )
          })}
        </SortableContext>
        {adding ? (
          <QuickAddTicket
            columnId={column.id}
            onClose={() => setAdding(false)}
            onCreated={scrollToEnd}
            epicId={newTicketEpicId}
            isHidden={isHidden}
            onOpenTicket={onOpenTicket}
          />
        ) : (
          <Button
            variant="ghost"
            size="sm"
            className="justify-start text-muted-foreground hover:bg-background/60"
            onClick={() => setAdding(true)}
          >
            <PlusIcon />
            Add ticket
          </Button>
        )}
      </div>
    </section>
  )
}
