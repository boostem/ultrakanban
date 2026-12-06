import type { ReactNode } from 'react'
import { RotateCwIcon } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

/** What a missing board or pull request says: the server's message names internal ids. */
export const NOT_FOUND_MESSAGE = 'It may have been deleted, or the link is wrong.'

/** A page or panel that failed to load: what failed, why, and a Try again button (plus e.g. a link back in `children`). */
export function ErrorState({
  title,
  message,
  onRetry,
  retrying,
  inline,
  className,
  children,
}: {
  title: string
  message: ReactNode
  onRetry?: () => void
  /** Disables Try again while the retry is under way. */
  retrying?: boolean
  /** Inside a page that has its own heading: a smaller `h2`, left-aligned panel instead of a centered page. */
  inline?: boolean
  className?: string
  children?: ReactNode
}) {
  const Heading = inline ? 'h2' : 'h1'
  return (
    <div
      role="alert"
      className={cn(
        'grid justify-items-center gap-3 text-center',
        inline ? 'py-8' : 'flex-1 place-content-center p-6',
        className,
      )}
    >
      <Heading className={cn('font-semibold', inline ? 'text-base' : 'text-lg')}>{title}</Heading>
      <p className="max-w-md text-sm text-muted-foreground">{message}</p>
      {(onRetry || children) && (
        <div className="flex flex-wrap justify-center gap-2">
          {onRetry && (
            <Button variant="outline" onClick={onRetry} disabled={retrying}>
              <RotateCwIcon className={cn(retrying && 'animate-spin')} />
              Try again
            </Button>
          )}
          {children}
        </div>
      )}
    </div>
  )
}
