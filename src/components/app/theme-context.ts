import { useStoredState } from '@/hooks/use-stored-state'
import { storageKeys } from '@/lib/storage'

export type Theme = 'light' | 'dark' | 'system'

/** The theme setting, shared by every component through useStoredState (no provider needed). */
export function useTheme() {
  const [theme, setTheme] = useStoredState<Theme>(storageKeys.theme, 'system')
  return { theme, setTheme }
}
