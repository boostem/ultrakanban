import { useCallback, useMemo } from 'react'
import { DEFAULT_VIEW, normalizeViewPrefs, type ViewPrefs } from '@/lib/board-view'
import { storageKeys } from '@/lib/storage'
import { useStoredState } from './use-stored-state'

/** The board's view preferences, with what older saved ones lack filled in from the defaults. */
export function useViewPrefs(boardId: string) {
  const [stored, setStored] = useStoredState<ViewPrefs>(storageKeys.view(boardId), DEFAULT_VIEW)
  const prefs = useMemo(() => normalizeViewPrefs(stored), [stored])
  const setPrefs = useCallback(
    (next: ViewPrefs | ((previous: ViewPrefs) => ViewPrefs)) =>
      setStored(typeof next === 'function' ? (previous) => next(normalizeViewPrefs(previous)) : next),
    [setStored],
  )
  return [prefs, setPrefs] as const
}
