import type { SkillFinding } from '@shared/domain'
import { findingPlace, sortFindings } from '@/lib/skills'
import { cn } from '@/lib/utils'

/** The scan's findings, the worst first. */
export function SkillFindings({ findings, className }: { findings: SkillFinding[]; className?: string }) {
  if (!findings.length) return <p className="text-xs text-muted-foreground">No findings.</p>
  return (
    <ul className={cn('grid grid-cols-[minmax(0,1fr)] gap-2', className)}>
      {sortFindings(findings).map((finding, index) => (
        <li key={`${finding.id}-${index}`} className="grid gap-1 rounded-md border p-2 text-xs">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <span className="font-semibold uppercase">{finding.severity}</span>
            <span>{finding.pattern}</span>
            <span className="font-mono break-all text-muted-foreground">{findingPlace(finding)}</span>
          </p>
          {finding.finding && (
            <code className="rounded bg-muted px-1.5 py-1 font-mono break-all whitespace-pre-wrap">
              {finding.finding}
            </code>
          )}
        </li>
      ))}
    </ul>
  )
}
