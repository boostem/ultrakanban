import type { ReactNode } from 'react'
import { Link } from 'wouter'
import { cn } from '@/lib/utils'

interface StatProps {
  label: string
  value: ReactNode
  detail: ReactNode
  /** A second line of detail, if any. */
  more?: ReactNode
  /** Where the number is broken down: a page of the app, or an element of this one, by `#id`. */
  href?: string
}

const STAT_CLASS = 'rounded-xl border bg-card p-4'
const STAT_LINK_CLASS = cn(
  STAT_CLASS,
  'transition-colors hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
)

/** A headline number; its detail wraps rather than being cut off, so keep it short. */
export function Stat({ label, value, detail, more, href }: StatProps) {
  const body = (
    <>
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tracking-tight">{value}</p>
      <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
      {more && <p className="text-xs text-muted-foreground">{more}</p>}
    </>
  )
  if (!href) return <div className={STAT_CLASS}>{body}</div>
  if (href.startsWith('#'))
    return (
      <a href={href} className={STAT_LINK_CLASS}>
        {body}
      </a>
    )
  return (
    <Link href={href} className={STAT_LINK_CLASS}>
      {body}
    </Link>
  )
}

/** A tab's headline numbers: one row of four, two to a row on narrow screens. */
export function StatRow({ children }: { children: ReactNode }) {
  return <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{children}</div>
}
