import { type KeyboardEvent, useState } from 'react'
import { toast } from 'sonner'
import type { Ticket } from '@shared/domain'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { useBoardContext } from './board-context'

interface QuickAddTicketProps {
  columnId: string
  onClose: () => void
  onCreated: () => void
  /** The epic new tickets go in: the one the board is filtered to, if exactly one. */
  epicId?: string | null
  /** Whether the current search or filters hide a ticket. */
  isHidden?: (ticket: Ticket) => boolean
  onOpenTicket?: (ticketId: string) => void
}

/** Inline title-only ticket creation; stays open for rapid entry. */
export function QuickAddTicket({
  columnId,
  onClose,
  onCreated,
  epicId = null,
  isHidden,
  onOpenTicket,
}: QuickAddTicketProps) {
  const { actions } = useBoardContext()
  const [title, setTitle] = useState('')

  const submit = async () => {
    const trimmed = title.trim()
    if (!trimmed) return onClose()
    setTitle('')
    const ticket = await actions.createTicket({ title: trimmed, column: columnId, ...(epicId ? { epic: epicId } : {}) })
    onCreated()
    if (ticket && isHidden?.(ticket)) {
      toast(`#${ticket.number} added, but your search or filters hide it`, {
        action: onOpenTicket && { label: 'Open', onClick: () => onOpenTicket(ticket.id) },
      })
    }
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      void submit()
    } else if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
  }

  return (
    <div className="rounded-lg border bg-card p-2 shadow-xs">
      <Textarea
        autoFocus
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => !title.trim() && onClose()}
        placeholder="Ticket title"
        rows={2}
        className="min-h-0 resize-none border-0 bg-transparent! p-1 text-base shadow-none focus-visible:ring-0 md:text-[13px]"
      />
      <div className="mt-1 flex items-center justify-end gap-1">
        <Button size="xs" variant="ghost" onMouseDown={(event) => event.preventDefault()} onClick={onClose}>
          Cancel
        </Button>
        <Button size="xs" onMouseDown={(event) => event.preventDefault()} onClick={submit}>
          Add
        </Button>
      </div>
    </div>
  )
}
