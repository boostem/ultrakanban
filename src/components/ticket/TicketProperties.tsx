import {
  CalendarIcon,
  ContainerIcon,
  CpuIcon,
  GaugeIcon,
  HandIcon,
  LayersIcon,
  TagIcon,
  UnplugIcon,
  SlidersHorizontalIcon,
  UserRoundIcon,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { AGENT_DEFAULTS, type Ticket } from '@shared/domain'
import { EpicChip } from '@/components/common/EpicChip'
import { JevBadge } from '@/components/common/JevBadge'
import { PriorityIcon } from '@/components/common/PriorityIcon'
import { ColorDot, TagChip } from '@/components/common/TagChip'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { outsideAgent, outsideAgentNote } from '@/lib/board-view'
import {
  agentOptionsLabel,
  COST_NOTE,
  dueState,
  formatCost,
  formatDueDate,
  formatModel,
  formatTokens,
} from '@/lib/format'
import { PRIORITY_LABELS } from '@/lib/priority'
import { cn } from '@/lib/utils'
import { useBoardContext } from '../board/board-context'
import {
  AssigneePicker,
  AgentOptionsPicker,
  ColumnPicker,
  DueDatePicker,
  EffortPicker,
  EpicPicker,
  ModelPicker,
  PriorityPicker,
  TagPicker,
} from './pickers'
import { SuggestionChip } from './SuggestionChip'
import { PullRequestField } from './PullRequestField'

function Property({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="py-1.5 text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0">{children}</dd>
    </>
  )
}

const triggerClass = 'h-auto min-h-7 w-full justify-start px-2 py-1 text-left font-normal whitespace-normal'

export function TicketProperties({ ticket }: { ticket: Ticket }) {
  const { actions, detail, moveTicket, columnsById, tagsById, epicsById } = useBoardContext()
  const column = columnsById.get(ticket.columnId)
  // In review or done, the ticket's model no longer matters, so Jev isn't offered there.
  const pastWork =
    ticket.columnId === detail.board.reviewColumnId ||
    ticket.columnId === (detail.board.doneColumnId ?? detail.columns.at(-1)?.id)
  const tags = ticket.tagIds.flatMap((tagId) => tagsById.get(tagId) ?? [])
  const epic = ticket.epicId ? epicsById.get(ticket.epicId) : undefined
  const outsider = outsideAgent(ticket, detail.board, column)
  const showAgentOptions = detail.board.agentEnabled || detail.board.autoMerge
  const agentOptionsSet = ticket.agentDocker !== null || ticket.agentUltracode || ticket.noAutoMerge
  const showModel = detail.board.agentEnabled || ticket.agentModel !== null
  const showEffort = detail.board.agentEnabled || ticket.agentEffort !== null
  const showSuggested = detail.board.agentEnabled
  const showOptions = showAgentOptions || agentOptionsSet
  const showUsage = ticket.usage.runs > 0
  // The 'Agent' subheading only appears over at least one agent row.
  const showAgentGroup = showModel || showEffort || showSuggested || showOptions || showUsage

  return (
    <dl className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-start gap-x-2 gap-y-0.5">
      <Property label="Status">
        <ColumnPicker value={ticket.columnId} onChange={(columnId) => moveTicket(ticket.id, columnId)}>
          <Button variant="ghost" size="sm" className={triggerClass}>
            {column && <ColorDot color={column.color} />}
            <span className="truncate">{column?.name}</span>
          </Button>
        </ColumnPicker>
      </Property>

      <Property label="Priority">
        <PriorityPicker value={ticket.priority} onChange={(priority) => actions.updateTicket(ticket.id, { priority })}>
          <Button variant="ghost" size="sm" className={triggerClass}>
            <PriorityIcon priority={ticket.priority} />
            {PRIORITY_LABELS[ticket.priority]}
          </Button>
        </PriorityPicker>
      </Property>

      <Property label="Assignee">
        <AssigneePicker value={ticket.assignee} onChange={(assignee) => actions.updateTicket(ticket.id, { assignee })}>
          <Button variant="ghost" size="sm" className={triggerClass}>
            {ticket.assignee ? (
              <>
                <UserAvatar name={ticket.assignee} size="xs" />
                <span className="truncate">{ticket.assignee}</span>
              </>
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <UserRoundIcon />
                Unassigned
              </span>
            )}
          </Button>
        </AssigneePicker>
        {outsider && (
          <p
            className="flex min-w-0 items-center gap-1.5 px-2 pb-1 text-xs text-violet-700 dark:text-violet-300"
            title={outsideAgentNote(detail.board)}
          >
            <UnplugIcon className="size-3 shrink-0" />
            <span className="truncate">External agent · not run by the loop</span>
          </p>
        )}
      </Property>

      <Property label="Epic">
        <EpicPicker value={ticket.epicId} onChange={(epicId) => actions.updateTicket(ticket.id, { epicId })}>
          <Button variant="ghost" size="sm" className={triggerClass}>
            {epic ? (
              <EpicChip epic={epic} />
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <LayersIcon />
                No epic
              </span>
            )}
          </Button>
        </EpicPicker>
      </Property>

      <Property label="Tags">
        <TagPicker value={ticket.tagIds} onChange={(tagIds) => actions.updateTicket(ticket.id, { tagIds })}>
          <Button variant="ghost" size="sm" className={cn(triggerClass, 'flex-wrap gap-1')}>
            {tags.length ? (
              tags.map((tag) => <TagChip key={tag.id} tag={tag} />)
            ) : (
              <span className="flex items-center gap-1.5 text-muted-foreground">
                <TagIcon />
                Add tags
              </span>
            )}
          </Button>
        </TagPicker>
      </Property>

      <Property label="Pull request">
        <PullRequestField ticket={ticket} />
      </Property>

      <Property label="Due date">
        <DueDatePicker value={ticket.dueDate} onChange={(dueDate) => actions.updateTicket(ticket.id, { dueDate })}>
          <Button
            variant="ghost"
            size="sm"
            className={cn(
              triggerClass,
              !ticket.dueDate && 'text-muted-foreground',
              ticket.dueDate && dueState(ticket.dueDate) === 'overdue' && 'text-red-600 dark:text-red-400',
            )}
          >
            <CalendarIcon />
            {ticket.dueDate ? formatDueDate(ticket.dueDate) : 'No due date'}
          </Button>
        </DueDatePicker>
      </Property>

      {showAgentGroup && (
        <dt className="col-span-2 mt-3 border-t px-2 pt-3 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
          Agent
        </dt>
      )}

      {showModel && (
        <Property label="Agent model">
          <ModelPicker
            value={ticket.agentModel}
            onChange={(agentModel) => actions.updateTicket(ticket.id, { agentModel })}
          >
            <Button
              variant="ghost"
              size="sm"
              className={cn(triggerClass, !ticket.agentModel && 'text-muted-foreground')}
            >
              <CpuIcon />
              {ticket.agentModel
                ? formatModel(ticket.agentModel)
                : `Board default (${formatModel(detail.board.agentModel ?? AGENT_DEFAULTS.model)})`}
            </Button>
          </ModelPicker>
        </Property>
      )}

      {showEffort && (
        <Property label="Agent effort">
          <EffortPicker
            value={ticket.agentEffort}
            onChange={(agentEffort) => actions.updateTicket(ticket.id, { agentEffort })}
          >
            <Button
              variant="ghost"
              size="sm"
              className={cn(triggerClass, !ticket.agentEffort && 'text-muted-foreground')}
            >
              <GaugeIcon />
              {ticket.agentEffort ?? `Board default (${detail.board.agentEffort ?? AGENT_DEFAULTS.effort})`}
            </Button>
          </EffortPicker>
        </Property>
      )}

      {showSuggested && (
        <Property label="Suggested">
          {/* Asking Jev costs a TypeSafe call, so only on click, and not once the ticket is past being worked. */}
          <SuggestionChip
            title={ticket.title}
            description={ticket.description}
            tagIds={ticket.tagIds}
            epicId={ticket.epicId}
            agentModel={ticket.agentModel}
            agentEffort={ticket.agentEffort}
            autoAskJev={false}
            bare
            canAskJev={!pastWork}
            emptyText={ticket.jevPick ? undefined : 'None'}
            onApply={(agentModel, agentEffort) => actions.updateTicket(ticket.id, { agentModel, agentEffort })}
          />
          {ticket.jevPick && <JevBadge pick={ticket.jevPick} className="ml-2 inline-block" />}
        </Property>
      )}

      {showOptions && (
        <Property label="Agent options">
          <AgentOptionsPicker
            value={ticket}
            onChange={(patch) => actions.updateTicket(ticket.id, patch)}
            showAgent={detail.board.agentEnabled}
            showAutoMerge={detail.board.autoMerge}
          >
            <Button
              variant="ghost"
              size="sm"
              className={cn(triggerClass, !agentOptionsSet && 'text-muted-foreground')}
              title="Where the agent runs this ticket, ultracode and auto-merge"
            >
              {ticket.noAutoMerge ? <HandIcon /> : ticket.agentDocker ? <ContainerIcon /> : <SlidersHorizontalIcon />}
              {agentOptionsLabel(ticket)}
            </Button>
          </AgentOptionsPicker>
        </Property>
      )}

      {showUsage && (
        <Property label="Usage">
          <p className="px-2 py-1.5 text-sm tabular-nums">
            {formatTokens(ticket.usage.tokens)} tokens
            {ticket.usage.costUsd !== null && (
              <span title={COST_NOTE}>
                {' '}
                · {formatCost(ticket.usage.costUsd)} <span className="text-muted-foreground">est.</span>
              </span>
            )}
            <span className="text-muted-foreground">
              {' '}
              over {ticket.usage.runs} {ticket.usage.runs === 1 ? 'run' : 'runs'}
            </span>
          </p>
        </Property>
      )}
    </dl>
  )
}
