import type { ReactNode } from 'react'
import { ArchiveIcon, CircleOffIcon, LayersIcon, ListFilterIcon, UserRoundXIcon, XIcon } from 'lucide-react'
import { IconButton } from '@/components/common/IconButton'
import { PriorityIcon } from '@/components/common/PriorityIcon'
import { ColorDot } from '@/components/common/TagChip'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { AGENT_EFFORTS, TICKET_SIZES } from '@shared/domain'
import { activeFilterCount, modelsOf, NO_FILTER, type TicketFilter } from '@/lib/board-view'
import { swatch } from '@/lib/colors'
import { formatModel } from '@/lib/format'
import { PRIORITIES_DESC, PRIORITY_LABELS } from '@/lib/priority'
import { useBoardContext } from './board-context'

const toggle = <T,>(values: T[], value: T) =>
  values.includes(value) ? values.filter((other) => other !== value) : [...values, value]

/** Keeps the menu open so several values can be toggled in a row. */
const keepOpen = (event: Event) => event.preventDefault()

interface FilterOption<T> {
  value: T
  label: ReactNode
}

/** One filter's submenu: its row, with how many of its values are selected, and a checkbox per value. */
function FilterSubmenu<T>({
  label,
  options,
  selected,
  onChange,
  className = 'max-h-80 w-48 overflow-y-auto',
  empty,
}: {
  label: string
  options: FilterOption<T>[]
  selected: T[]
  onChange: (next: T[]) => void
  className?: string
  /** Shown instead of the options when there are none. */
  empty?: string
}) {
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        {label}
        {selected.length > 0 && (
          <span className="ml-auto text-xs text-muted-foreground tabular-nums">{selected.length}</span>
        )}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className={className}>
        {options.length === 0 && empty && <div className="px-2 py-1.5 text-sm text-muted-foreground">{empty}</div>}
        {options.map((option) => (
          <DropdownMenuCheckboxItem
            key={String(option.value)}
            checked={selected.includes(option.value)}
            onSelect={keepOpen}
            onCheckedChange={() => onChange(toggle(selected, option.value))}
          >
            {option.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

interface FilterMenuProps {
  filter: TicketFilter
  onChange: (filter: TicketFilter) => void
  /** Tickets archived for having been done a while; the menu only offers to show them when there are some. */
  archivedCount: number
  showArchived: boolean
  onShowArchivedChange: (showArchived: boolean) => void
}

export function FilterMenu({ filter, onChange, archivedCount, showArchived, onShowArchivedChange }: FilterMenuProps) {
  const { detail, assignees, ticketsById } = useBoardContext()
  const models = modelsOf([...ticketsById.values()])
  const count = activeFilterCount(filter)
  const set =
    <K extends keyof TicketFilter>(key: K) =>
    (values: TicketFilter[K]) =>
      onChange({ ...filter, [key]: values })

  return (
    <div className="flex items-center">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" size="sm" className={count ? 'rounded-r-none border-r-0' : ''}>
            <ListFilterIcon />
            <span className="hidden sm:inline">Filter</span>
            {count > 0 && (
              <span className="rounded bg-primary px-1 text-[10px] leading-4 text-primary-foreground tabular-nums">
                {count}
              </span>
            )}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-48">
          <FilterSubmenu
            label="Priority"
            className="w-44"
            options={PRIORITIES_DESC.map((priority) => ({
              value: priority,
              label: (
                <>
                  <PriorityIcon priority={priority} />
                  {PRIORITY_LABELS[priority]}
                </>
              ),
            }))}
            selected={filter.priorities}
            onChange={set('priorities')}
          />
          <FilterSubmenu
            label="Tags"
            empty="No tags"
            options={detail.tags.map((tag) => ({
              value: tag.id,
              label: (
                <>
                  <ColorDot color={tag.color} />
                  <span className="truncate">{tag.name}</span>
                </>
              ),
            }))}
            selected={filter.tagIds}
            onChange={set('tagIds')}
          />
          <FilterSubmenu
            label="Epic"
            className="max-h-80 w-52 overflow-y-auto"
            options={[
              {
                value: null,
                label: (
                  <>
                    <CircleOffIcon className="text-muted-foreground" />
                    No epic
                  </>
                ),
              },
              ...detail.epics.map((epic) => ({
                value: epic.id,
                label: (
                  <>
                    <LayersIcon style={swatch(epic.color)} className="text-(--swatch)" />
                    <span className="truncate">{epic.title}</span>
                  </>
                ),
              })),
            ]}
            selected={filter.epicIds}
            onChange={set('epicIds')}
          />
          <FilterSubmenu
            label="Assignee"
            options={[
              {
                value: null,
                label: (
                  <>
                    <UserRoundXIcon className="text-muted-foreground" />
                    Unassigned
                  </>
                ),
              },
              ...assignees.map((name) => ({
                value: name,
                label: (
                  <>
                    <UserAvatar name={name} size="xs" />
                    <span className="truncate">{name}</span>
                  </>
                ),
              })),
            ]}
            selected={filter.assignees}
            onChange={set('assignees')}
          />
          <FilterSubmenu
            label="Model"
            options={[null, ...models].map((model) => ({
              value: model,
              label: <span className="truncate">{model === null ? 'Board default' : formatModel(model)}</span>,
            }))}
            selected={filter.models}
            onChange={set('models')}
          />
          <FilterSubmenu
            label="Effort"
            className="w-44"
            options={[null, ...AGENT_EFFORTS].map((effort) => ({ value: effort, label: effort ?? 'Board default' }))}
            selected={filter.efforts}
            onChange={set('efforts')}
          />
          <FilterSubmenu
            label="Estimate"
            className="w-44"
            options={[null, ...TICKET_SIZES].map((size) => ({ value: size, label: size ?? 'No estimate' }))}
            selected={filter.estimates}
            onChange={set('estimates')}
          />
          {archivedCount > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuCheckboxItem
                checked={showArchived}
                onSelect={keepOpen}
                onCheckedChange={(checked) => onShowArchivedChange(checked === true)}
              >
                <ArchiveIcon className="text-muted-foreground" />
                Show archived
                <span className="ml-auto text-xs text-muted-foreground tabular-nums">{archivedCount}</span>
              </DropdownMenuCheckboxItem>
            </>
          )}
          {count > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => onChange(NO_FILTER)}>
                <XIcon />
                Clear filters
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {count > 0 && (
        <IconButton
          variant="outline"
          className="rounded-l-none"
          label="Clear filters"
          onClick={() => onChange(NO_FILTER)}
        >
          <XIcon />
        </IconButton>
      )}
    </div>
  )
}
