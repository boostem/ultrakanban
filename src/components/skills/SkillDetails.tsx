import { FileIcon, Loader2Icon, TerminalIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { SKILL_CHECK_HOURS, type SkillDetail, type SkillSummary } from '@shared/domain'
import { Markdown } from '@/components/common/Markdown'
import { RelativeTime } from '@/components/common/RelativeTime'
import { useSkill } from '@/hooks/queries'
import { errorMessage } from '@/lib/api'
import { formatBytes, formatDateTime } from '@/lib/format'
import { scanKind, skillText, skippedNote } from '@/lib/skills'
import { SkillActions } from './SkillActions'
import { SkillFindings } from './SkillFindings'
import { SkillTickets } from './SkillTickets'

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="grid grid-cols-[minmax(0,1fr)] gap-1.5">
      <h4 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">{title}</h4>
      {children}
    </section>
  )
}

function Scan({ scan }: { scan: SkillDetail['scan'] }) {
  if (!scan) return <p className="text-xs text-muted-foreground">Not scanned yet.</p>
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {scanKind(scan)}
        {scan.llm && ' (Claude read it too)'}, {scan.scanner}, {formatDateTime(scan.scannedAt)}
        {!scan.complete && !scan.error && ' (incomplete: not every check ran)'}
      </p>
      {scan.error && (
        <p className="text-xs break-words text-destructive">
          The deep scan did not finish, so this is the static scan’s result: {scan.error}
        </p>
      )}
      <SkillFindings findings={scan.findings} />
    </>
  )
}

/** When the skill was last checked for a newer version and replaced by one, and the newer one it goes on without. */
function Version({ skill: { checkedAt, replacedAt, skippedUpdate } }: { skill: SkillDetail }) {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        {checkedAt ? (
          <>
            Checked <RelativeTime iso={checkedAt} />
          </>
        ) : (
          'Not checked for a newer version yet'
        )}
        {replacedAt && (
          <>
            , updated <RelativeTime iso={replacedAt} />
          </>
        )}
        {`. It is checked at most once in ${SKILL_CHECK_HOURS} hours, when a ticket gets it or someone asks.`}
      </p>
      {skippedUpdate && (
        <>
          <p className="text-xs">
            {skippedNote(skippedUpdate)} ({formatDateTime(skippedUpdate.scannedAt)}). The library keeps the version it
            has.
          </p>
          {skippedUpdate.error && (
            <p className="text-xs break-words">Its deep scan did not finish: {skippedUpdate.error}</p>
          )}
          {skippedUpdate.findings.length > 0 && <SkillFindings findings={skippedUpdate.findings} />}
        </>
      )}
    </>
  )
}

function Files({ files }: { files: SkillDetail['files'] }) {
  if (!files.length) return <p className="text-xs text-muted-foreground">No files.</p>
  return (
    <ul className="grid grid-cols-[minmax(0,1fr)] gap-0.5 text-xs">
      {files.map((file) => {
        const Icon = file.executable ? TerminalIcon : FileIcon
        return (
          <li key={file.path} className="flex items-center gap-1.5">
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="font-mono break-all">{file.path}</span>
            {file.executable && (
              <span className="shrink-0 font-medium text-amber-700 dark:text-amber-400">executable</span>
            )}
            <span className="ml-auto shrink-0 text-muted-foreground tabular-nums">{formatBytes(file.size)}</span>
          </li>
        )
      })}
    </ul>
  )
}

/** All that is known of a skill: its scan, files, tickets and text, with what a person can do about it. */
export function SkillDetails({ skill, onNavigate }: { skill: SkillSummary; onNavigate?: () => void }) {
  const detail = useSkill(skill.id)
  if (detail.isPending) {
    return (
      <p className="flex items-center gap-2 py-3 text-xs text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" />
        Loading the skill…
      </p>
    )
  }
  if (detail.isError) return <p className="py-2 text-xs text-destructive">{errorMessage(detail.error)}</p>

  const { scan, files, tickets, skillMd } = detail.data
  const text = skillText(skillMd)
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4 pt-2">
      <SkillActions skill={detail.data} />
      <Part title="Scan">
        <Scan scan={scan} />
      </Part>
      {detail.data.ref !== null && (
        <Part title="Newer versions">
          <Version skill={detail.data} />
        </Part>
      )}
      <Part title="Files">
        <Files files={files} />
      </Part>
      <Part title="Tickets that got it">
        {tickets.length ? (
          <SkillTickets tickets={tickets} showBoard onNavigate={onNavigate} />
        ) : (
          <p className="text-xs text-muted-foreground">None yet.</p>
        )}
      </Part>
      <Part title="SKILL.md">
        {text ? (
          <Markdown className="max-h-80 overflow-auto rounded-md border p-3">{text}</Markdown>
        ) : (
          <p className="text-xs text-muted-foreground">Not fetched yet.</p>
        )}
      </Part>
    </div>
  )
}
