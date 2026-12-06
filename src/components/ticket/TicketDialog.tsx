import {
  BanIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  LinkIcon,
  MoreHorizontalIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Link } from 'wouter'
import { openBlockers } from '@shared/blockers'
import type { Ticket } from '@shared/domain'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { PriorityIcon } from '@/components/common/PriorityIcon'
import { ColorDot } from '@/components/common/TagChip'
import { UserAvatar } from '@/components/common/UserAvatar'
import { WaitingBadge } from '@/components/common/WaitingBadge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { copyText } from '@/lib/clipboard'
import { formatDateTime, formatRelative, ticketRef } from '@/lib/format'
import { ticketHref } from '@/lib/overview'
import { PRIORITY_LABELS } from '@/lib/priority'
import { cn } from '@/lib/utils'
import { useBoardContext } from '../board/board-context'
import { RunStatus } from '../board/RunStatus'
import { ActivityFeed } from './ActivityFeed'
import { AttachmentsSection } from './attachments'
import { DescriptionEditor } from './DescriptionEditor'
import { PlanApproval } from './PlanApproval'
import { SubticketsSection } from './SubticketsSection'
import { TicketProperties } from './TicketProperties'
import { TitleInput } from './TitleInput'
import { useAttachmentUploads } from './use-attachment-uploads'
import { useDescriptionSaver } from './use-description-saver'

interface TicketDialogProps {
  ticketId: string | null
  onClose: () => void
}

export function TicketDialog({ ticketId, onClose }: TicketDialogProps) {
  const { ticketsById } = useBoardContext()
  const ticket = ticketId ? ticketsById.get(ticketId) : undefined

  // The ticket this dialog closed itself (after a delete, say) or already said is gone, so it says so only once.
  const handled = useRef<string | null>(null)
  const close = useCallback(() => {
    handled.current = ticketId
    onClose()
  }, [ticketId, onClose])

  // The ticket was deleted (possibly by someone else) or the link is stale.
  useEffect(() => {
    if (!ticketId || ticket) return
    if (handled.current !== ticketId) toast.error('That ticket no longer exists')
    handled.current = ticketId
    onClose()
  }, [ticketId, ticket, onClose])

  return (
    <Dialog open={!!ticket} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        showCloseButton={false}
        // Radix listens for Escape on the document in the capture phase, before any field's own handler, so a field
        // holding unsent text (data-keep-on-escape) can only keep the dialog open from here: blur it instead.
        onEscapeKeyDown={(event) => {
          const target = event.target
          if (target instanceof HTMLElement && target.dataset.keepOnEscape !== undefined) {
            event.preventDefault()
            target.blur()
          }
        }}
        className="flex h-dvh max-h-dvh w-full max-w-none flex-col gap-0 overflow-hidden rounded-none p-0 sm:h-[min(92dvh,56rem)] sm:max-w-[min(64rem,calc(100%-3rem))] sm:rounded-xl"
      >
        {ticket && <TicketDetail key={ticket.id} ticket={ticket} onClose={close} />}
      </DialogContent>
    </Dialog>
  )
}

function TicketDetail({ ticket, onClose }: { ticket: Ticket; onClose: () => void }) {
  const { actions, columnsById, detail, ticketsById } = useBoardContext()
  // Same as the card: the tickets it waits for that aren't done yet, which is why the agent leaves it alone.
  const blockers = openBlockers(ticket, detail.tickets, detail.board.doneColumnId ?? detail.columns.at(-1)?.id).flatMap(
    (number) => detail.tickets.find((other) => other.number === number) ?? [],
  )
  const parent = ticket.parentId ? ticketsById.get(ticket.parentId) : undefined
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [copied, setCopied] = useState(false)
  // Below md the property list is folded into a one-line summary so the description shows on the first screen.
  const [showDetails, setShowDetails] = useState(false)
  const column = columnsById.get(ticket.columnId)
  const uploads = useAttachmentUploads(ticket.id)
  const description = useDescriptionSaver(ticket, actions)

  const copy = async (text: string, message: string) => {
    try {
      await copyText(text)
    } catch {
      toast.error("Couldn't copy to the clipboard")
      return false
    }
    toast.success(message)
    return true
  }

  const copyLink = async () => {
    if (!(await copy(window.location.href, 'Link copied'))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <>
      <header className="flex min-h-12 shrink-0 flex-wrap items-center gap-x-1.5 gap-y-1 border-b py-2 pr-2 pl-4 text-sm sm:h-12 sm:flex-nowrap sm:py-0">
        {parent && (
          <>
            <Link
              href={ticketHref(parent)}
              className="font-mono text-xs text-muted-foreground hover:text-foreground hover:underline"
              title={`Sub-ticket of ${ticketRef(parent.number)}: ${parent.title}`}
            >
              {ticketRef(parent.number)}
            </Link>
            <ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
          </>
        )}
        <span className="font-mono text-xs text-muted-foreground">{ticketRef(ticket.number)}</span>
        <ChevronRightIcon className="size-3.5 text-muted-foreground/60" />
        {column && (
          <span className="flex min-w-0 items-center gap-1.5 text-xs">
            <ColorDot color={column.color} />
            <span className="truncate">{column.name}</span>
          </span>
        )}
        {/* On a phone the waiting and blocked badges and run status take a second row, so they don't run under the buttons. */}
        <div className="order-last flex min-w-0 basis-full items-center gap-3.5 empty:hidden sm:order-none sm:ml-2 sm:basis-auto">
          <WaitingBadge ticket={ticket} className="text-xs [&_svg]:size-3.5" />
          {blockers.length > 0 && (
            <span
              className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-400 [&_svg]:size-3.5"
              title="Waits for these tickets to be done; the agent won't take it until then"
            >
              <BanIcon />
              <span>
                Blocked by{' '}
                {blockers.map((blocker, index) => (
                  <span key={blocker.id}>
                    {index > 0 && ', '}
                    <Link href={ticketHref(blocker)} className="hover:underline">
                      {ticketRef(blocker.number)}
                    </Link>
                  </span>
                ))}
              </span>
            </span>
          )}
          {ticket.run && <RunStatus ticket={ticket} className="mt-0 text-xs" />}
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-0.5">
          <Button variant="ghost" size="icon-sm" aria-label="Copy link" onClick={copyLink}>
            {copied ? <CheckIcon /> : <LinkIcon />}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label="Ticket actions">
                <MoreHorizontalIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44">
              <DropdownMenuItem onSelect={() => copy(ticket.id, 'Ticket ID copied')}>Copy ticket ID</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => copy(ticket.description, 'Markdown copied')}>
                Copy as markdown
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setConfirmingDelete(true)}>
                <Trash2Icon />
                Delete ticket
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <DialogClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close">
              <XIcon />
            </Button>
          </DialogClose>
        </div>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto"
        onPaste={(event) => {
          const files = [...event.clipboardData.files]
          if (!files.length) return
          event.preventDefault()
          void uploads.upload(files)
        }}
      >
        <div className="grid gap-x-8 gap-y-5 px-4 py-5 sm:px-8 sm:py-7 md:grid-cols-[minmax(0,1fr)_16rem] md:grid-rows-[auto_1fr]">
          <DialogTitle asChild>
            <TitleInput value={ticket.title} onCommit={(title) => actions.updateTicket(ticket.id, { title })} />
          </DialogTitle>
          <DialogDescription className="sr-only">Ticket details</DialogDescription>

          <button
            type="button"
            aria-expanded={showDetails}
            aria-controls="ticket-details"
            onClick={() => setShowDetails((shown) => !shown)}
            className="-mt-2 flex min-w-0 items-center gap-3 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent md:hidden"
          >
            <span className="sr-only">Details:</span>
            <span className="flex min-w-0 items-center gap-1.5">
              {column && <ColorDot color={column.color} />}
              <span className="truncate">{column?.name}</span>
            </span>
            <span className="flex shrink-0 items-center gap-1.5">
              <PriorityIcon priority={ticket.priority} />
              {PRIORITY_LABELS[ticket.priority]}
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              {ticket.assignee ? (
                <>
                  <UserAvatar name={ticket.assignee} size="xs" />
                  <span className="truncate">{ticket.assignee}</span>
                </>
              ) : (
                <span className="truncate text-muted-foreground">Unassigned</span>
              )}
            </span>
            <ChevronDownIcon
              className={cn(
                'ml-auto size-4 shrink-0 text-muted-foreground transition-transform',
                showDetails && 'rotate-180',
              )}
            />
          </button>

          <aside
            id="ticket-details"
            className={cn(
              'md:sticky md:top-0 md:col-start-2 md:row-span-2 md:row-start-1 md:block md:self-start',
              showDetails ? 'block' : 'hidden',
            )}
          >
            <TicketProperties ticket={ticket} />
            <p className="mt-4 border-t px-2 pt-3 text-xs leading-relaxed text-muted-foreground">
              Created <span title={formatDateTime(ticket.createdAt)}>{formatRelative(ticket.createdAt)}</span>
              <br />
              Updated <span title={formatDateTime(ticket.updatedAt)}>{formatRelative(ticket.updatedAt)}</span>
            </p>
          </aside>

          <div className="grid min-w-0 content-start gap-8 md:col-start-1">
            <PlanApproval ticket={ticket} />
            <div className="relative grid gap-2">
              {/* Always there, so screen readers announce changes; out of the flow, so nothing moves. */}
              <p
                aria-live="polite"
                className="pointer-events-none absolute top-1.5 right-0 z-10 flex items-center gap-1 rounded bg-background px-1.5 py-0.5 text-xs text-muted-foreground empty:hidden"
              >
                {description.status === 'saving' && 'Saving…'}
                {description.status === 'saved' && (
                  <>
                    <CheckIcon className="size-3.5" aria-hidden />
                    Saved
                  </>
                )}
              </p>
              {description.conflict !== null && (
                <div
                  role="alert"
                  className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-900 dark:text-amber-200"
                >
                  <p className="flex items-start gap-2">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" />
                    Someone changed this description while you were editing it, so your edit isn’t saved. Your text is
                    kept below.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5 pl-6">
                    <Button size="sm" variant="outline" onClick={description.copyConflict}>
                      Copy my text
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={description.loadLatest}
                      title={
                        description.copyFailed
                          ? 'Drops your text, which couldn’t be copied, and shows the description as it is now'
                          : 'Copies your text, then shows the description as it is now'
                      }
                    >
                      {description.copyFailed ? 'Load the latest anyway' : 'Load the latest'}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={description.saveMine}>
                      Save mine anyway
                    </Button>
                  </div>
                </div>
              )}
              <DescriptionEditor
                key={description.editorKey}
                value={ticket.description}
                onChange={description.onChange}
                onBlur={description.onBlur}
                onSync={description.onSync}
                hasUnsavedEdits={description.hasUnsavedEdits}
                className="-mx-3"
              />
            </div>
            <SubticketsSection ticket={ticket} />
            <AttachmentsSection ticketId={ticket.id} uploads={uploads} />
            <ActivityFeed
              ticketId={ticket.id}
              pullRequest={ticket.pullRequest}
              run={ticket.run}
              assignee={ticket.assignee}
              approval={ticket.approval}
            />
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmingDelete}
        onOpenChange={setConfirmingDelete}
        title={`Delete ${ticketRef(ticket.number)}?`}
        description="The ticket and its activity will be permanently deleted."
        confirmLabel="Delete ticket"
        onConfirm={() => {
          onClose()
          void actions.deleteTicket(ticket.id)
        }}
      />
    </>
  )
}
