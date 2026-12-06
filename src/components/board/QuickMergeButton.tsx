import { GitMergeIcon, Loader2Icon } from 'lucide-react'
import { type SyntheticEvent, useState } from 'react'
import type { Ticket } from '@shared/domain'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { MERGE_METHOD_LABELS, pullRequestName } from '@/lib/pull-request'
import { useBoardContext } from './board-context'

const stop = (event: SyntheticEvent) => event.stopPropagation()

/** Merges a reviewed ticket's pull request right from its card, after a quick confirmation. */
export function QuickMergeButton({ ticket }: { ticket: Ticket }) {
  const { actions, detail } = useBoardContext()
  const [open, setOpen] = useState(false)
  const [merging, setMerging] = useState(false)
  // The board's setting; the server falls back to a method the repository allows.
  const method = detail.board.mergeMethod
  const pullRequest = ticket.pullRequest
  if (!pullRequest) return null
  const name = pullRequestName(pullRequest)

  const merge = async () => {
    setMerging(true)
    const merged = await actions.mergeTicket(ticket.id, method ?? undefined)
    setMerging(false)
    if (merged) setOpen(false)
  }

  return (
    // The popover's events bubble through React to the card even though it is portaled: keep them from opening
    // the ticket or starting a drag.
    <div className="-my-1 ml-auto" onClick={stop} onPointerDown={stop} onKeyDown={stop}>
      <Popover open={open} onOpenChange={(next) => !merging && setOpen(next)}>
        <PopoverTrigger asChild>
          <Button
            size="xs"
            variant="outline"
            className="h-5 px-1.5 text-[11px] text-foreground"
            aria-label={`Merge pull request ${name}`}
            title={`Merge pull request ${name}`}
          >
            <GitMergeIcon />
            Merge
          </Button>
        </PopoverTrigger>
        <PopoverContent align="end" className="w-72">
          <div className="grid gap-0.5">
            <p className="font-medium">Merge {name}?</p>
            {pullRequest.title && <p className="truncate text-xs text-muted-foreground">{pullRequest.title}</p>}
          </div>
          <p className="text-xs text-muted-foreground">
            {method ? MERGE_METHOD_LABELS[method] : 'The first merge method the repository allows'}
          </p>
          <div className="flex justify-end gap-1.5">
            <Button size="sm" variant="ghost" disabled={merging} onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={merging} onClick={merge}>
              {merging ? <Loader2Icon className="animate-spin" /> : <GitMergeIcon />}
              Merge
            </Button>
          </div>
        </PopoverContent>
      </Popover>
    </div>
  )
}
