import type { SkillSummary } from '@shared/domain'
import { RelativeTime } from '@/components/common/RelativeTime'
import { formatTokens, plural } from '@/lib/format'
import { skillLinks, skippedNote, unreadNote, unusedReason } from '@/lib/skills'
import { cn } from '@/lib/utils'

/** What is said of a skill before it is opened up: where it is from, how often it was read and why it isn't used. */
export function SkillNotes({ skill }: { skill: SkillSummary }) {
  const links = skillLinks(skill)
  const reason = unusedReason(skill)
  const link = 'underline underline-offset-2 hover:text-foreground'

  return (
    <>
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
    </>
  )
}
