import { ChevronRightIcon } from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { Link } from 'wouter'
import type { SkillSummary } from '@shared/domain'
import { RelativeTime } from '@/components/common/RelativeTime'
import { DataTable, Muted, ROW, TD_NUM, TH_LEFT, TH_RIGHT, TH_STICKY } from '@/components/overview/DataTable'
import { Stat, StatRow } from '@/components/overview/Stat'
import { AddSkill } from '@/components/skills/AddSkill'
import { DeepScanSwitch } from '@/components/skills/DeepScanSwitch'
import { EmptyLibrary, Failed, Loading } from '@/components/skills/LibraryState'
import { SkillDetails } from '@/components/skills/SkillDetails'
import { SkillNotes } from '@/components/skills/SkillNotes'
import { VerdictBadge } from '@/components/skills/VerdictBadge'
import { useBoards, useSkills } from '@/hooks/queries'
import { useRefetchWhileWaiting } from '@/hooks/use-refetch-while-waiting'
import { formatDateTime, formatTokens, plural } from '@/lib/format'
import {
  boardSkillsHref,
  boardsFindingSkills,
  scanKind,
  skillLinks,
  STATUS_LABELS,
  statusCounts,
  unusedReason,
} from '@/lib/skills'
import { cn } from '@/lib/utils'

const COLUMNS = 8

const LINK = 'underline-offset-2 hover:underline'

/** One skill of the library, and under it, once opened, all that the board's Skills dialog shows of it. */
function LibraryRow({
  skill,
  revealed,
}: {
  skill: SkillSummary
  /** Set on the skill just added, anew each time: the row is scrolled to and marked. */
  revealed?: number
}) {
  const [open, setOpen] = useState(false)
  const detailsId = useId()
  const row = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (revealed !== undefined) row.current?.scrollIntoView({ block: 'nearest' })
  }, [revealed])
  const reason = unusedReason(skill)

  return (
    <>
      <tr ref={row} className={cn(ROW, 'align-top', revealed !== undefined && 'bg-accent/50', open && 'border-b-0')}>
        <th scope="row" className={cn(TH_STICKY, 'max-w-72 min-w-40')}>
          <button
            type="button"
            aria-expanded={open}
            aria-controls={detailsId}
            onClick={() => setOpen(!open)}
            className="flex items-start gap-1 rounded-sm text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRightIcon
              className={cn('mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}
            />
            <span className="break-words">{skill.name}</span>
          </button>
        </th>
        <td className="max-w-48 px-3 py-2">
          <a
            href={skillLinks(skill).skillsSh}
            target="_blank"
            rel="noreferrer"
            className={cn(LINK, 'break-words text-muted-foreground')}
          >
            {skill.source}
          </a>
        </td>
        <td className={TD_NUM}>{skill.installs === null ? <Muted>—</Muted> : formatTokens(skill.installs)}</td>
        <td className="px-3 py-2 whitespace-nowrap">
          <VerdictBadge scan={skill.scan} />
          {skill.scan && <div className="mt-0.5 text-xs text-muted-foreground">{scanKind(skill.scan)}</div>}
        </td>
        <td className="max-w-56 min-w-44 px-3 py-2">
          {STATUS_LABELS[skill.status]}
          {!open && reason && <div className="text-xs text-muted-foreground">{reason}</div>}
        </td>
        <td className="max-w-48 px-3 py-2">
          {skill.boards.length ? (
            <ul>
              {skill.boards.map((board) => (
                <li key={board.id}>
                  <Link href={boardSkillsHref(board.id)} className="break-words underline underline-offset-2">
                    {board.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Muted>—</Muted>
          )}
        </td>
        <td className={TD_NUM} title={skill.lastUsedAt ? `Last read ${formatDateTime(skill.lastUsedAt)}` : undefined}>
          {skill.uses || <Muted>0</Muted>}
        </td>
        <td className="px-3 py-2 text-right whitespace-nowrap text-muted-foreground">
          <RelativeTime iso={skill.createdAt} />
        </td>
      </tr>
      <tr id={detailsId} hidden={!open} className="border-b last:border-0">
        <td colSpan={COLUMNS} className="p-0">
          {/* As wide as what shows of the table, also while it is scrolled sideways on a narrow screen. */}
          {open && (
            <div className="sticky left-0 grid w-[100cqw] grid-cols-[minmax(0,1fr)] gap-1 px-4 pt-1 pb-4 sm:px-8">
              <SkillNotes skill={skill} />
              <SkillDetails skill={skill} />
            </div>
          )}
        </td>
      </tr>
    </>
  )
}

function LibraryTable({ library, added }: { library: SkillSummary[]; added: { id: string; times: number } | null }) {
  return (
    <DataTable
      head={
        <>
          <th scope="col" className={TH_STICKY}>
            Skill
          </th>
          <th scope="col" className={TH_LEFT}>
            Source
          </th>
          <th scope="col" className={TH_RIGHT}>
            Installs
          </th>
          <th scope="col" className={TH_LEFT}>
            Verdict
          </th>
          <th scope="col" className={TH_LEFT}>
            Status
          </th>
          <th scope="col" className={TH_LEFT} title="Boards whose tickets got it">
            Boards
          </th>
          <th scope="col" className={TH_RIGHT} title="Runs that read its SKILL.md">
            Runs read
          </th>
          <th scope="col" className={TH_RIGHT}>
            Added
          </th>
        </>
      }
    >
      {library.map((skill) => (
        <LibraryRow key={skill.id} skill={skill} revealed={added?.id === skill.id ? added.times : undefined} />
      ))}
    </DataTable>
  )
}

/** The whole skill library, which all boards share: the overview's Skills tab. */
export function SkillLibrary() {
  const library = useSkills()
  const boards = useBoards()
  const [added, setAdded] = useState<{ id: string; times: number } | null>(null)
  useRefetchWhileWaiting(library.data)

  if (library.isError && !library.data) return <Failed error={library.error} retry={() => void library.refetch()} />
  if (!library.data) return <Loading label="Loading the library…" />

  const counts = statusCounts(library.data)
  const finding = boards.data && boardsFindingSkills(boards.data)
  const other = [
    counts.disabled && `${counts.disabled} off`,
    counts.requested && `${counts.requested} being fetched`,
  ].filter(Boolean)

  return (
    <>
      <StatRow>
        <Stat
          label="In use"
          value={counts.active}
          detail={`Of ${plural(library.data.length, 'skill')}`}
          more={other.length > 0 && other.join(', ')}
        />
        <Stat label="Not used" value={counts.held} detail="Held: not scanned SAFE" />
        <Stat label="Blocked" value={counts.blocked} detail="The scan said not to install" />
        <Stat label="Boards finding skills" value={finding ?? '—'} detail="“Find skills for use cases” on" />
      </StatRow>
      <div className="grid grid-cols-1 items-start gap-3 lg:grid-cols-2">
        <DeepScanSwitch />
        <AddSkill
          library={library.data}
          onAdded={(id) => setAdded((last) => ({ id, times: (last?.times ?? 0) + 1 }))}
        />
      </div>
      {library.data.length ? (
        <LibraryTable library={library.data} added={added} />
      ) : (
        <EmptyLibrary>
          {finding
            ? 'Skills show up here as tickets need them.'
            : 'Turn it on for a board in its Board settings, under Agent.'}
        </EmptyLibrary>
      )}
    </>
  )
}
