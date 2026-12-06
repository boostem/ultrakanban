import { useCallback, useState } from 'react'
import { toast } from 'sonner'
import { errorMessage } from '@/lib/api'

/**
 * A busy flag for one request at a time. `run(action)` sets busy, awaits the action and returns its result; if it
 * throws, the error shows in a toast and `run` returns undefined. Busy clears either way.
 */
export function useBusyAction() {
  const [busy, setBusy] = useState(false)
  const run = useCallback(async <T>(action: () => Promise<T>): Promise<T | undefined> => {
    setBusy(true)
    try {
      return await action()
    } catch (error) {
      toast.error(errorMessage(error))
      return undefined
    } finally {
      setBusy(false)
    }
  }, [])
  return [busy, run] as const
}
