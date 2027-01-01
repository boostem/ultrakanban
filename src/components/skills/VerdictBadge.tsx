import type { SkillSummary } from '@shared/domain'
import { cn } from '@/lib/utils'

const COLORS = {
  SAFE: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400',
  CAUTION: 'bg-amber-500/15 text-amber-700 dark:text-amber-400',
  DO_NOT_INSTALL: 'bg-red-500/15 text-red-700 dark:text-red-400',
} as const

/** What the scan said of a skill, with its risk score out of 100. */
export function VerdictBadge({ scan }: { scan: Pick<NonNullable<SkillSummary['scan']>, 'verdict' | 'score'> | null }) {
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        scan ? COLORS[scan.verdict] : 'bg-muted text-muted-foreground',
      )}
      title={scan ? `Risk score ${scan.score} of 100` : undefined}
    >
      {scan ? scan.verdict : 'Not scanned'}
      {scan && <span className="tabular-nums opacity-70">{scan.score}</span>}
    </span>
  )
}
