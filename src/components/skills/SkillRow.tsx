import { ChevronRightIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import type { SkillSummary } from '@shared/domain'
import { RelativeTime } from '@/components/common/RelativeTime'
import { useSkill } from '@/hooks/queries'
import { formatTokens, plural } from '@/lib/format'
import { scanKind, skillLinks, skippedNote, unreadNote, unusedReason } from '@/lib/skills'
import { cn } from '@/lib/utils'
import { SkillDetails } from './SkillDetails'
import { SkillTickets } from './SkillTickets'
import { VerdictBadge } from './VerdictBadge'

/** A skill of the library, which opens to all that is known of it (see `SkillDetails`). */
export function SkillRow({
  skill,
  ticketsOf,
  onNavigate,
  revealed,
}: {
  skill: SkillSummary
  /** A board whose tickets that got the skill are listed in the row. */
  ticketsOf?: string
  onNavigate?: () => void
  /** Set on the skill just added, anew each time: its group is opened and the row scrolled to and marked. */
  revealed?: number
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const row = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (revealed === undefined) return
    const fold = row.current?.closest('details')
    if (fold) fold.open = true
    row.current?.scrollIntoView({ block: 'nearest' })
  }, [revealed])
  const detail = useSkill(skill.id, ticketsOf !== undefined)
  const tickets = ticketsOf ? detail.data?.tickets.filter((ticket) => ticket.board.id === ticketsOf) : undefined
  const links = skillLinks(skill)
  const reason = unusedReason(skill)
  const link = 'underline underline-offset-2 hover:text-foreground'

  return (
    <li
      ref={row}
      className={cn('grid grid-cols-[minmax(0,1fr)] gap-1 py-2.5', revealed !== undefined && 'bg-accent/50')}
    >
      <div className="flex items-start gap-2">
        <button
          type="button"
          aria-expanded={open}
          aria-controls={detailsId}
          onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 items-center gap-1 rounded-sm text-left font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <ChevronRightIcon
            className={cn('size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
          />
          <span className="break-words">{skill.name}</span>
        </button>
        {skill.scan && <span className="shrink-0 py-0.5 text-xs text-muted-foreground">{scanKind(skill.scan)}</span>}
        <VerdictBadge scan={skill.scan} />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-1 pl-5">
        {skill.description && (
          <p className="line-clamp-2 text-xs break-words text-muted-foreground">{skill.description}</p>
        )}
        <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
          <a href={links.skillsSh} target="_blank" rel="noreferrer" className={cn(link, 'break-all')}>
            {skill.source}/{skill.skillId}
          </a>
          <a href={links.github} target="_blank" rel="noreferrer" className={link}>
            GitHub
          </a>
          {skill.installs !== null && <span>{`${formatTokens(skill.installs)} installs`}</span>}
          {skill.lastUsedAt ? (
            <span>
              Read in {plural(skill.uses, 'run')}, last <RelativeTime iso={skill.lastUsedAt} />
            </span>
          ) : (
            <span>{unreadNote(skill)}</span>
          )}
          {skill.replacedAt && (
            <span>
              Updated <RelativeTime iso={skill.replacedAt} />
            </span>
          )}
        </p>
        {reason && <p className="text-xs">Not used: {reason}</p>}
        {skill.allowedBy && skill.status === 'active' && (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Used anyway, as {skill.allowedBy} chose
            {skill.scan ? `, although the scan said ${skill.scan.verdict}` : ''}.
          </p>
        )}
        {skill.error && (
          <p className="text-xs break-words text-destructive">The last fetch, scan or check failed: {skill.error}</p>
        )}
        {skill.rescanRequestedAt && <p className="text-xs text-muted-foreground">A new scan is waiting to run.</p>}
        {skill.updateRequestedAt && (
          <p className="text-xs text-muted-foreground">A check for a newer version is waiting to run.</p>
        )}
        {skill.skippedUpdate && <p className="text-xs text-muted-foreground">{skippedNote(skill.skippedUpdate)}.</p>}
        {tickets && tickets.length > 0 && <SkillTickets tickets={tickets} onNavigate={onNavigate} />}
        {ticketsOf && detail.isError && (
          <p className="text-xs text-destructive">{plural(skill.ticketCount, 'ticket')} could not be loaded.</p>
        )}
      </div>
      <div id={detailsId} hidden={!open} className="pl-5">
        {open && <SkillDetails skill={skill} onNavigate={onNavigate} />}
      </div>
    </li>
  )
}
