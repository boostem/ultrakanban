import { KeyboardIcon, ListChecksIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'
import { type ReactNode, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useHotkey } from '@/hooks/use-hotkey'
import type { ViewPrefs } from '@/lib/board-view'
import { useBoardContext } from './board-context'
import { FilterMenu } from './FilterMenu'
import { NewEpicButton } from './NewEpicButton'
import { SortMenu } from './SortMenu'

const SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ['/'], label: 'Search' },
  { keys: ['C'], label: 'New ticket' },
  { keys: ['X'], label: 'Select tickets' },
  { keys: ['Esc'], label: 'Stop selecting' },
  { keys: ['↑', '↓', '←', '→'], label: 'Move focus between cards' },
  { keys: ['↵'], label: 'Open the focused card' },
  { keys: ['⇧', '←', '/', '→'], label: 'Move the focused card a column' },
  { keys: ['?'], label: 'Show these shortcuts' },
]

function ShortcutsHelp() {
  const [open, setOpen] = useState(false)
  useHotkey('?', () => setOpen((value) => !value))
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          className="hidden sm:inline-flex"
          aria-label="Keyboard shortcuts"
          title="Keyboard shortcuts (?)"
        >
          <KeyboardIcon />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        className="w-auto gap-1.5 text-xs"
        side="bottom"
        align="end"
        // Keep the board's Escape hotkey (clear selection) from firing on the keypress that closes this list.
        onEscapeKeyDown={(event) => event.stopPropagation()}
      >
        {SHORTCUTS.map(({ keys, label }) => (
          <div key={label} className="flex items-center gap-2">
            <KbdGroup>
              {keys.map((key, index) => (
                <Kbd key={index}>{key}</Kbd>
              ))}
            </KbdGroup>
            <span>{label}</span>
          </div>
        ))}
        <p className="mt-1 text-muted-foreground">Ctrl/⌘-click or shift-click a card to select it</p>
      </PopoverContent>
    </Popover>
  )
}

interface BoardToolbarProps {
  query: string
  onQueryChange: (query: string) => void
  prefs: ViewPrefs
  onPrefsChange: (prefs: ViewPrefs) => void
  visibleCount: number
  totalCount: number
  archivedCount: number
  onNewTicket: () => void
  /** False on a board without columns: there is nowhere to put a new ticket. */
  canCreate: boolean
  /** Whether clicks select tickets, for bulk actions. */
  selecting: boolean
  onSelectingChange: (selecting: boolean) => void
  /** The epics strip: inline after Select on wide screens, on a line of its own below them on narrow ones. */
  children?: ReactNode
}

export function BoardToolbar({
  query,
  onQueryChange,
  prefs,
  onPrefsChange,
  visibleCount,
  totalCount,
  archivedCount,
  onNewTicket,
  canCreate,
  selecting,
  onSelectingChange,
  children,
}: BoardToolbarProps) {
  const { detail } = useBoardContext()
  const searchRef = useRef<HTMLInputElement>(null)
  useHotkey('/', () => searchRef.current?.focus())
  useHotkey('c', () => canCreate && onNewTicket())
  useHotkey('x', () => onSelectingChange(!selecting))

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-4 py-2">
      <InputGroup className="h-7 max-w-64 min-w-0 flex-1">
        <InputGroupAddon>
          <SearchIcon />
        </InputGroupAddon>
        <InputGroupInput
          ref={searchRef}
          value={query}
          onChange={(event) => onQueryChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return
            onQueryChange('')
            event.currentTarget.blur()
          }}
          placeholder="Search tickets"
          aria-label="Search tickets"
        />
        <InputGroupAddon align="inline-end">
          {query ? (
            <InputGroupButton size="icon-xs" aria-label="Clear search" onClick={() => onQueryChange('')}>
              <XIcon />
            </InputGroupButton>
          ) : (
            <Kbd className="hidden sm:inline-flex">/</Kbd>
          )}
        </InputGroupAddon>
      </InputGroup>
      <FilterMenu
        filter={prefs.filter}
        onChange={(filter) => onPrefsChange({ ...prefs, filter })}
        archivedCount={archivedCount}
        showArchived={!!prefs.showArchived}
        onShowArchivedChange={(showArchived) => onPrefsChange({ ...prefs, showArchived })}
      />
      <SortMenu value={prefs.sort} onChange={(sort) => onPrefsChange({ ...prefs, sort })} />
      <ShortcutsHelp />
      <Button
        variant={selecting ? 'secondary' : 'outline'}
        size="sm"
        aria-pressed={selecting}
        aria-label="Select tickets"
        title="Select several tickets to change them together (X). Ctrl/⌘-click or shift-click also selects."
        onClick={() => onSelectingChange(!selecting)}
      >
        <ListChecksIcon />
        <span className="hidden sm:inline">Select</span>
      </Button>
      {detail.epics.length === 0 && <NewEpicButton />}
      {children}
      <span className="ml-auto hidden text-xs text-muted-foreground tabular-nums md:inline">
        {visibleCount === totalCount ? `${totalCount} tickets` : `${visibleCount} of ${totalCount} tickets`}
      </span>
      {/* A disabled button gets no pointer events, so the wrapper carries the tooltip. */}
      <span className="ml-auto flex md:ml-0" title={canCreate ? undefined : 'Add a column first'}>
        <Button size="sm" onClick={onNewTicket} disabled={!canCreate} aria-label="New ticket">
          <PlusIcon />
          <span className="hidden sm:inline">New ticket</span>
          <Kbd className="hidden bg-primary-foreground/15 text-primary-foreground sm:inline-flex">C</Kbd>
        </Button>
      </span>
    </div>
  )
}
