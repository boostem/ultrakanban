import { formatDateTime, formatRelative } from '@/lib/format'

/** A time as people say it, e.g. `5 minutes ago`, with the exact date and time as its tooltip. */
export function RelativeTime({ iso, className }: { iso: string; className?: string }) {
  return (
    <time dateTime={iso} title={formatDateTime(iso)} className={className}>
      {formatRelative(iso)}
    </time>
  )
}
