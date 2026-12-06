/** True on macOS and iOS, where shortcuts use ⌘ instead of Ctrl. Falls back to the user agent when `platform` is empty. */
export function isMacPlatform(platform: string, userAgent = ''): boolean {
  return /Mac|iPhone|iPad/.test(platform || userAgent)
}

const isMac = typeof navigator !== 'undefined' && isMacPlatform(navigator.platform, navigator.userAgent)

/** The modifier key's name in shortcut hints: '⌘' on a Mac, 'Ctrl' elsewhere. */
export const modKey = isMac ? '⌘' : 'Ctrl'

/** A modifier shortcut as shown in a tooltip: '⌘B' on a Mac, 'Ctrl+B' elsewhere. */
export function modShortcut(key: string, mac = isMac): string {
  return mac ? `⌘${key}` : `Ctrl+${key}`
}
