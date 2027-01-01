import { useQueryClient } from '@tanstack/react-query'
import { ChevronRightIcon, Loader2Icon } from 'lucide-react'
import { type ReactNode, useEffect, useState } from 'react'
import { useBoardContext } from '@/components/board/board-context'
import { AddSkill } from '@/components/skills/AddSkill'
import { DeepScanSwitch } from '@/components/skills/DeepScanSwitch'
import { SkillRow } from '@/components/skills/SkillRow'
import { SkillSearches } from '@/components/skills/SkillSearches'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { queryKeys, useSkills, useSkillSearches } from '@/hooks/queries'
import { errorMessage } from '@/lib/api'
import { awaitsLoop, groupSkills, SEARCHES_SHOWN } from '@/lib/skills'

/** How often the library is read again while a skill waits for a loop, which no live update tells of. */
const WAITING_REFETCH_MS = 5000

export function SkillsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[90dvh] grid-cols-[minmax(0,1fr)] content-start overflow-y-auto sm:max-w-2xl"
        // The dialog itself, not whichever fold has loaded first.
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          ;(event.currentTarget as HTMLElement).focus()
        }}
      >
        <DialogHeader>
          <DialogTitle>Skills</DialogTitle>
          <DialogDescription>
            The skill library all your boards share, and what this board’s tickets got from it.
          </DialogDescription>
        </DialogHeader>
        <Skills onNavigate={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  )
}

/** A part of the list that opens and closes. */
function Fold({
  title,
  count,
  open,
  children,
}: {
  title: string
  count?: number
  open?: boolean
  children: ReactNode
}) {
  return (
    <details open={open} className="group/fold">
      <summary className="flex cursor-pointer list-none items-center gap-1 border-b pb-1 text-sm font-medium [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="size-4 text-muted-foreground transition-transform group-open/fold:rotate-90" />
        {title}
        {count !== undefined && <span className="ml-auto text-muted-foreground tabular-nums">{count}</span>}
      </summary>
      {children}
    </details>
  )
}

function Loading({ label }: { label: string }) {
  return (
    <p className="flex items-center gap-2 py-4 text-sm text-muted-foreground">
      <Loader2Icon className="size-4 animate-spin" />
      {label}
    </p>
  )
}

function Failed({ error, retry }: { error: unknown; retry: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-2 py-2">
      <p className="text-sm text-destructive">{errorMessage(error)}</p>
      <Button variant="outline" size="sm" onClick={retry}>
        Try again
      </Button>
    </div>
  )
}

/** Mounted with the dialog's content, so the library is only loaded while it is open. */
function Skills({ onNavigate }: { onNavigate: () => void }) {
  const { detail } = useBoardContext()
  const boardId = detail.board.id
  const library = useSkills()
  const onBoard = useSkills(boardId)
  const searches = useSkillSearches(boardId)
  const enabled = detail.board.agentFindSkills
  const [added, setAdded] = useState<{ id: string; times: number } | null>(null)
  const queryClient = useQueryClient()
  const waiting = library.data?.some(awaitsLoop)
  useEffect(() => {
    if (!waiting) return
    const refetch = () => void queryClient.invalidateQueries({ queryKey: queryKeys.allSkills })
    const timer = setInterval(refetch, WAITING_REFETCH_MS)
    return () => clearInterval(timer)
  }, [waiting, queryClient])

  const list = () => {
    const failed = library.isError ? library : onBoard.isError ? onBoard : null
    if (failed) return <Failed error={failed.error} retry={() => void failed.refetch()} />
    if (!library.data || !onBoard.data) return <Loading label="Loading the library…" />
    if (!library.data.length) {
      return (
        <div className="grid gap-1 py-4 text-center text-sm">
          <p className="font-medium">The library is empty</p>
          <p className="text-muted-foreground">
            With “Find skills for use cases” on, the agent looks for a skill that fits the tools a ticket needs, scans
            what it downloads and uses it if it scans SAFE.{' '}
            {enabled
              ? 'It is on for this board: skills show up here as tickets need them.'
              : 'Turn it on in Board settings, under Agent.'}
          </p>
        </div>
      )
    }
    return groupSkills(library.data, onBoard.data).map((group) => (
      <Fold key={group.id} title={group.label} count={group.skills.length} open={!group.collapsed}>
        <ul className="grid grid-cols-[minmax(0,1fr)] divide-y">
          {group.skills.map((skill) => (
            <SkillRow
              key={skill.id}
              skill={skill}
              ticketsOf={group.id === 'used' ? boardId : undefined}
              onNavigate={onNavigate}
              revealed={added?.id === skill.id ? added.times : undefined}
            />
          ))}
        </ul>
      </Fold>
    ))
  }

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-4">
      {!enabled && (
        <p className="rounded-md bg-amber-500/10 px-3 py-2 text-xs">
          “Find skills for use cases” is off, so this board’s tickets don’t find or use skills until it is turned on in
          Board settings, under Agent.
        </p>
      )}
      <DeepScanSwitch />
      <AddSkill
        library={library.data ?? []}
        onAdded={(id) => setAdded((last) => ({ id, times: (last?.times ?? 0) + 1 }))}
      />
      {list()}
      <Fold title="Searches">
        {searches.isError ? (
          <Failed error={searches.error} retry={() => void searches.refetch()} />
        ) : !searches.data ? (
          <Loading label="Loading searches…" />
        ) : (
          <SkillSearches
            searches={searches.data.slice(0, SEARCHES_SHOWN)}
            library={library.data ?? []}
            tickets={detail.tickets}
            onNavigate={onNavigate}
          />
        )}
      </Fold>
    </div>
  )
}
