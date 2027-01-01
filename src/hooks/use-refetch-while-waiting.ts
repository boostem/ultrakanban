import { useQueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import type { SkillSummary } from '@shared/domain'
import { awaitsLoop } from '@/lib/skills'
import { queryKeys } from './queries'

/** How often the library is read again while a skill waits for a loop, which no live update tells of. */
const WAITING_REFETCH_MS = 5000

export function useRefetchWhileWaiting(library: readonly SkillSummary[] | undefined) {
  const queryClient = useQueryClient()
  const waiting = library?.some(awaitsLoop)
  useEffect(() => {
    if (!waiting) return
    const refetch = () => void queryClient.invalidateQueries({ queryKey: queryKeys.allSkills })
    const timer = setInterval(refetch, WAITING_REFETCH_MS)
    return () => clearInterval(timer)
  }, [waiting, queryClient])
}
