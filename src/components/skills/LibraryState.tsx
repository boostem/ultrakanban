import { Loader2Icon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { errorMessage } from '@/lib/api'

export function Loading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
      <Loader2Icon className="size-4 animate-spin" />
      {label}
    </p>
  )
}

export function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-2">
      <p className="text-sm text-destructive">{errorMessage(error)}</p>
      <Button variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/** A library without skills; `children` says how some get there from where it is shown. */
export function EmptyLibrary({ children }: { children: ReactNode }) {
  return (
    <div className="grid gap-1 py-4 text-center text-sm">
      <p className="font-medium">The library is empty</p>
      <p className="text-muted-foreground">
        With “Find skills for use cases” on, the agent looks for a skill that fits the tools a ticket needs, scans what
        it downloads and uses it if it scans SAFE. {children}
      </p>
    </div>
  )
}
