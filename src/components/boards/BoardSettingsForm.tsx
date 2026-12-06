import { BotIcon, CircleAlertIcon, CircleCheckIcon, GitPullRequestIcon, PlusIcon, Settings2Icon } from 'lucide-react'
import { type FormEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { Link } from 'wouter'
import { useBoardContext } from '@/components/board/board-context'
import { CreateGitHubRepoDialog } from '@/components/boards/CreateGitHubRepoDialog'
import { ColorDot } from '@/components/common/TagChip'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useGitHubStatus, useSetup } from '@/hooks/queries'
import type { BoardPatch } from '@/lib/board-updates'
import { MERGE_METHOD_LABELS } from '@/lib/pull-request'
import { cn } from '@/lib/utils'
import {
  AGENT_DEFAULTS,
  AGENT_EFFORTS,
  AGENT_MAX_CONCURRENCY,
  AGENT_MODELS,
  type AgentEffort,
  type AgentModelAlias,
  agentWorkerName,
  type BoardSummary,
  JEV_DEFAULTS,
  type JevCombine,
  type JevMode,
  MERGE_METHODS,
  type MergeMethod,
  TICKET_SIZES,
  type TicketSize,
} from '@shared/domain'

const NONE = '__none'
const DEFAULT_EFFORT = '__default'
const DEFAULT_CONCURRENCY = '__default'

/** Choices for which estimated sizes the agent waits for approval on, by the smallest one held. */
const APPROVAL_CHOICES: Record<TicketSize, string> = {
  L: 'Large (L) tickets',
  M: 'Medium and large (M, L) tickets',
  S: 'Every ticket',
}

function ColumnSelect({ id, name, value }: { id: string; name: string; value: string | null }) {
  const { detail } = useBoardContext()
  return (
    <Select name={name} defaultValue={value ?? NONE}>
      <SelectTrigger id={id} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={NONE}>None</SelectItem>
        {detail.columns.map((column) => (
          <SelectItem key={column.id} value={column.id}>
            <ColorDot color={column.color} />
            {column.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function GitHubStatus() {
  const { data } = useGitHubStatus()
  if (!data) return null
  if (data.auth) {
    return (
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <CircleCheckIcon className="size-3.5 text-emerald-600 dark:text-emerald-400" />
        Checking pull requests on GitHub using{' '}
        {data.auth === 'gh' ? 'your gh CLI login' : data.auth === 'board' ? 'the token from Setup' : 'GITHUB_TOKEN'}.
      </p>
    )
  }
  return (
    <p className="flex gap-1.5 text-xs text-muted-foreground">
      <CircleAlertIcon className="mt-px size-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
      <span>
        Not signed in to GitHub, so only public repositories can be checked.{' '}
        <Link href="/setup" className="text-foreground underline underline-offset-2">
          Add a token in Setup
        </Link>
        .
      </span>
    </p>
  )
}

/** The page's sections, in the order the navigation lists them; their ids are the anchors that link to them. */
const SECTIONS = [
  { id: 'general', label: 'General', icon: Settings2Icon },
  { id: 'pull-requests', label: 'Pull requests', icon: GitPullRequestIcon },
  { id: 'agent', label: 'Agent', icon: BotIcon },
] as const

type SectionId = (typeof SECTIONS)[number]['id']

/** A centred column 48rem wide, with the section links beside it from lg up. */
const PAGE_WIDTH = 'mx-auto w-full max-w-3xl px-4 lg:max-w-[63rem]'

function Section({
  id,
  title,
  description,
  children,
}: {
  id: SectionId
  title: string
  description?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="grid scroll-mt-6 gap-5">
      <div className="grid gap-1 border-b pb-3">
        <h2 id={`${id}-heading`} className="text-lg font-semibold">
          {title}
        </h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {children}
    </section>
  )
}

/** Links to each section, beside them on wide screens, marking the one at the top of the page. */
function SectionNav({ active, badges }: { active: SectionId; badges: Partial<Record<SectionId, ReactNode>> }) {
  return (
    <nav
      aria-label="Settings sections"
      className="sticky top-6 hidden gap-0.5 self-start lg:col-start-1 lg:row-start-2 lg:grid"
    >
      {SECTIONS.map(({ id, label, icon: Icon }) => (
        <a
          key={id}
          href={`#${id}`}
          aria-current={id === active ? 'location' : undefined}
          className={cn(
            'flex items-center gap-2 rounded-md px-2 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground',
            id === active && 'bg-muted font-medium text-foreground',
          )}
        >
          <Icon className="size-4 shrink-0" aria-hidden />
          {label}
          {badges[id] && <span className="ml-auto">{badges[id]}</span>}
        </a>
      ))}
    </nav>
  )
}

/** A titled group of related fields within a section. */
function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <fieldset className="grid gap-3 border-t pt-4">
      <legend className="float-left mb-1 w-full text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {title}
      </legend>
      {children}
    </fieldset>
  )
}

function Hint({ children, indent }: { children: ReactNode; indent?: boolean }) {
  return <p className={cn('text-xs text-muted-foreground', indent && 'pl-6')}>{children}</p>
}

function CheckboxField({
  name,
  label,
  defaultChecked,
  checked,
  onChange,
  children,
}: {
  name: string
  label: ReactNode
  /** Either defaultChecked (the browser keeps the state) or checked with onChange (the form does). */
  defaultChecked?: boolean
  checked?: boolean
  onChange?: (checked: boolean) => void
  children?: ReactNode
}) {
  return (
    <div className="grid gap-1">
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name={name}
          defaultChecked={checked === undefined ? defaultChecked : undefined}
          checked={checked}
          onChange={onChange && ((event) => onChange(event.target.checked))}
          className="size-4 accent-primary"
        />
        {label}
      </label>
      {children && <Hint indent>{children}</Hint>}
    </div>
  )
}

type JevSettings = Pick<
  BoardSummary,
  'jevEnabled' | 'jevModels' | 'jevThreshold' | 'jevOnlyLower' | 'jevCombine' | 'jevMode'
>

/** The board's "Route with Jev" settings (see docs/JEV.md); greyed out and not saved without a TypeSafe API key. */
function JevFieldset({
  value,
  onChange,
  disabled,
}: {
  value: JevSettings
  onChange: (value: JevSettings) => void
  disabled: boolean
}) {
  const models = value.jevModels ?? [...AGENT_MODELS]
  const toggleModel = (model: AgentModelAlias, checked: boolean) => {
    const next = AGENT_MODELS.filter((each) => (each === model ? checked : models.includes(each)))
    if (next.length) onChange({ ...value, jevModels: next.length === AGENT_MODELS.length ? null : next })
  }
  return (
    <fieldset disabled={disabled} className="grid gap-5 border-t pt-5 disabled:opacity-50">
      <legend className="sr-only">Route with Jev</legend>
      <div className="grid gap-1">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input
            type="checkbox"
            checked={value.jevEnabled}
            onChange={(event) =>
              onChange({
                ...value,
                jevEnabled: event.target.checked,
                jevMode: value.jevMode ?? (event.target.checked ? JEV_DEFAULTS.mode : null),
              })
            }
            className="size-4 accent-primary"
          />
          Route with Jev
        </label>
        <p className="pl-6 text-xs text-muted-foreground">
          Jev (TypeSafe) picks the model and effort for tickets that don't set their own.
          {disabled && ' Needs a TypeSafe API key.'}
        </p>
      </div>
      {value.jevEnabled && (
        <>
          <div className="grid gap-2">
            <Label htmlFor="board-settings-jev-mode">Mode</Label>
            <Select
              value={value.jevMode ?? JEV_DEFAULTS.mode}
              onValueChange={(mode) => onChange({ ...value, jevMode: mode as JevMode })}
            >
              <SelectTrigger id="board-settings-jev-mode" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent position="popper">
                <SelectItem value="dry-run">Dry run — record Jev's picks only</SelectItem>
                <SelectItem value="on">On — work tickets at Jev's pick</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <span className="text-sm font-medium">Models Jev may pick</span>
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              {AGENT_MODELS.map((model) => (
                <label key={model} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={models.includes(model)}
                    onChange={(event) => toggleModel(model, event.target.checked)}
                    className="size-4 accent-primary"
                  />
                  {model}
                </label>
              ))}
            </div>
          </div>
          <details className="rounded-md border p-3 [&>div]:mt-4">
            <summary className="cursor-pointer text-sm font-medium">Advanced</summary>
            <div className="grid gap-1">
              <div className="flex items-center gap-2 text-sm">
                <Label htmlFor="board-settings-jev-threshold" className="font-normal">
                  Use its pick from a confidence of
                </Label>
                <Input
                  id="board-settings-jev-threshold"
                  type="number"
                  min={0}
                  max={1}
                  step={0.05}
                  value={value.jevThreshold ?? ''}
                  onChange={(event) => {
                    const threshold = event.target.value === '' ? null : Number(event.target.value)
                    onChange({
                      ...value,
                      jevThreshold: threshold === null || Number.isNaN(threshold) ? null : threshold,
                    })
                  }}
                  placeholder={String(JEV_DEFAULTS.threshold)}
                  className="h-7 w-20"
                />
              </div>
              <p className="text-xs text-muted-foreground">
                Below it, the similar-tickets suggestion or board setting is used.
              </p>
            </div>
            <div className="grid gap-1">
              <Label htmlFor="board-settings-jev-combine">When Jev and the similar-tickets suggestion disagree</Label>
              <Select
                value={value.jevCombine ?? JEV_DEFAULTS.combine}
                onValueChange={(combine) =>
                  onChange({ ...value, jevCombine: combine === JEV_DEFAULTS.combine ? null : (combine as JevCombine) })
                }
              >
                <SelectTrigger id="board-settings-jev-combine" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="jev-only">Use Jev only</SelectItem>
                  <SelectItem value="jev-first">Prefer Jev (fall back to similar tickets)</SelectItem>
                  <SelectItem value="higher">Use the higher setting</SelectItem>
                  <SelectItem value="lower">Use the lower setting</SelectItem>
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                The similar-tickets suggestion is what similar finished tickets used.
              </p>
            </div>
            <div className="grid gap-1">
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={value.jevOnlyLower}
                  onChange={(event) => onChange({ ...value, jevOnlyLower: event.target.checked })}
                  className="size-4 accent-primary"
                />
                Only pick cheaper settings
              </label>
              <p className="pl-6 text-xs text-muted-foreground">Never above the board's agent setting.</p>
            </div>
          </details>
        </>
      )}
    </fieldset>
  )
}

type FixRuns = Pick<BoardSummary, 'agentConflictModel' | 'agentConflictEffort' | 'agentCiModel' | 'agentCiEffort'>

/** Model and effort fields for one kind of fix run (merge conflicts or failing CI); empty is the default. */
function FixRunFields({
  id,
  label,
  model,
  effort,
  defaults,
  onChange,
}: {
  id: string
  label: string
  model: string | null
  effort: AgentEffort | null
  defaults: { model: string; effort: AgentEffort }
  onChange: (model: string | null, effort: AgentEffort | null) => void
}) {
  return (
    <>
      <div className="grid gap-2">
        <Label htmlFor={`board-settings-${id}-model`}>{label} model</Label>
        <Input
          id={`board-settings-${id}-model`}
          value={model ?? ''}
          placeholder={defaults.model}
          pattern="[\w.:\[\]\-]+(/[\w.:\[\]\-]+)*"
          maxLength={100}
          title="A model alias or name, e.g. sonnet, claude-sonnet-5-5 or qwen3-coder:30b"
          onChange={(event) => onChange(event.target.value.trim() || null, effort)}
        />
      </div>
      <div className="grid gap-2">
        <Label htmlFor={`board-settings-${id}-effort`}>{label} effort</Label>
        <Select
          value={effort ?? DEFAULT_EFFORT}
          onValueChange={(value) => onChange(model, value === DEFAULT_EFFORT ? null : (value as AgentEffort))}
        >
          <SelectTrigger id={`board-settings-${id}-effort`} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={DEFAULT_EFFORT}>Default ({defaults.effort})</SelectItem>
            {AGENT_EFFORTS.map((level) => (
              <SelectItem key={level} value={level}>
                {level}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </>
  )
}

/**
 * The settings page's body: every section stacked in one scrolling column, with links to them beside it on wide screens
 * and Save and Cancel in a bar at the bottom. Mounted once the board has loaded, so it starts from the saved settings.
 * `header` goes above the sections, and `onClose` runs on Cancel and after a successful Save.
 */
export function BoardSettingsForm({ header, onClose }: { header?: ReactNode; onClose: () => void }) {
  const { detail, actions } = useBoardContext()
  const [section, setSection] = useState<SectionId>('general')
  const [agent, setAgent] = useState(() => {
    const { agentName, agentModel, agentEffort } = detail.board
    return { agentName, agentModel, agentEffort }
  })
  const [agentEnabled, setAgentEnabled] = useState(detail.board.agentEnabled)
  const [agentConcurrency, setAgentConcurrency] = useState(detail.board.agentConcurrency)
  const [agentConflictConcurrency, setAgentConflictConcurrency] = useState(detail.board.agentConflictConcurrency)
  const [fixRuns, setFixRuns] = useState<FixRuns>(() => {
    const { agentConflictModel, agentConflictEffort, agentCiModel, agentCiEffort } = detail.board
    return { agentConflictModel, agentConflictEffort, agentCiModel, agentCiEffort }
  })
  const [githubRepo, setGithubRepo] = useState(detail.board.githubRepo ?? '')
  const [autoMerge, setAutoMerge] = useState(detail.board.autoMerge)
  const [deleteMergedBranches, setDeleteMergedBranches] = useState(detail.board.deleteMergedBranches)
  const [agentBacklog, setAgentBacklog] = useState(detail.board.agentBacklog)
  // Suggested settings, shown checked before Save and only once per opening: a board's first repository checks
  // auto-merge and branch deletion, turning on its agent for the first time checks taking backlog tickets. Opening
  // the settings alone never changes a stored value.
  const suggestMerging = useRef(!detail.board.githubRepo && !detail.board.localRepoPath)
  const suggestBacklog = useRef(!detail.board.agentEnabled && !detail.board.agentBacklog)
  const changeGithubRepo = (value: string) => {
    setGithubRepo(value)
    if (suggestMerging.current && value.trim()) {
      suggestMerging.current = false
      setAutoMerge(true)
      setDeleteMergedBranches(true)
    }
  }
  const changeAgentEnabled = (checked: boolean) => {
    setAgentEnabled(checked)
    if (suggestBacklog.current && checked) {
      suggestBacklog.current = false
      setAgentBacklog(true)
    }
  }
  const [localRepo, setLocalRepo] = useState(!!detail.board.localRepoPath)
  const [localRepoPath, setLocalRepoPath] = useState(detail.board.localRepoPath ?? `~/Projects/${detail.board.name}`)
  const [creatingRepo, setCreatingRepo] = useState(false)
  const [saving, setSaving] = useState(false)
  const signedIn = !!useGitHubStatus().data?.auth
  const hasBacklog = detail.columns.some((column) => column.name.toLowerCase() === 'backlog')
  const hasTypesafeKey = !!useSetup().data?.typesafe.source
  const [jev, setJev] = useState<JevSettings>(() => {
    const { jevEnabled, jevModels, jevThreshold, jevOnlyLower, jevCombine, jevMode } = detail.board
    return { jevEnabled, jevModels, jevThreshold, jevOnlyLower, jevCombine, jevMode }
  })
  // The Advanced fields start open when one of them isn't at its default, so a changed setting isn't hidden.
  const [advancedOpen] = useState(() => {
    const board = detail.board
    const differs = (value: string | number | null, fallback: string | number) => value !== null && value !== fallback
    return (
      board.agentName !== null ||
      board.agentMaxTurns !== null ||
      differs(board.agentConflictConcurrency, AGENT_DEFAULTS.conflictConcurrency) ||
      differs(board.agentConflictModel, AGENT_DEFAULTS.conflictModel) ||
      differs(board.agentConflictEffort, AGENT_DEFAULTS.conflictEffort) ||
      differs(board.agentCiModel, AGENT_DEFAULTS.ciModel) ||
      differs(board.agentCiEffort, AGENT_DEFAULTS.ciEffort) ||
      board.agentAllSkills ||
      board.agentDocker
    )
  })
  const form = useRef<HTMLFormElement>(null)
  const page = useRef<HTMLElement>(null)

  // A link to a section (`#agent`) scrolls to it once it is there: the board loads before the form shows.
  useEffect(() => {
    if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView()
  }, [])

  // The navigation marks the last section whose heading has reached the top of the page, or the last one once the
  // page is scrolled to its end.
  useEffect(() => {
    const element = page.current
    if (!element) return
    const update = () => {
      const top = element.getBoundingClientRect().top + 96
      const atEnd = element.scrollTop + element.clientHeight >= element.scrollHeight - 2
      let current: SectionId = SECTIONS[0].id
      for (const { id } of SECTIONS) {
        const section = document.getElementById(id)
        if (section && (atEnd || section.getBoundingClientRect().top <= top)) current = id
      }
      setSection(current)
    }
    update()
    element.addEventListener('scroll', update, { passive: true })
    return () => element.removeEventListener('scroll', update)
  }, [])

  // A field the browser finds invalid on Save may be in a closed Advanced fold, where it can't show why: open it, so
  // the browser can focus the field and show its message.
  useEffect(() => {
    const element = form.current
    if (!element) return
    const onInvalid = (event: Event) => {
      const details = (event.target as HTMLElement).closest('details')
      if (details) details.open = true
    }
    element.addEventListener('invalid', onInvalid, true)
    return () => element.removeEventListener('invalid', onInvalid, true)
  }, [])

  const badges: Partial<Record<SectionId, ReactNode>> = {
    agent: <StatusBadge on={agentEnabled} />,
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const name = String(data.get('name') ?? '').trim()
    if (!name) return
    const columnId = (field: string) => {
      const value = String(data.get(field) ?? NONE)
      return value === NONE ? null : value
    }
    const text = (field: string) => String(data.get(field) ?? '').trim() || null
    const archiveDays = Number(text('archiveDoneDays'))
    const maxTurns = Number(text('agentMaxTurns'))
    const approvalSize = String(data.get('approvalSize') ?? NONE)
    const mergeMethod = String(data.get('mergeMethod') ?? NONE)
    // Left alone without a key, as the settings aren't shown then.
    const jevPatch: BoardPatch = hasTypesafeKey ? jev : {}
    // Leaves only once saved: a refused patch (shown in a toast) keeps the page with every edit in it.
    setSaving(true)
    const saved = await actions.updateBoard({
      ...jevPatch,
      name,
      description: String(data.get('description') ?? ''),
      reviewColumnId: columnId('reviewColumn'),
      doneColumnId: columnId('doneColumn'),
      // A board has a GitHub repository or a local one: the toggle says which, and the other is cleared.
      githubRepo: localRepo ? null : text('githubRepo'),
      localRepoPath: localRepo ? text('localRepoPath') : null,
      agentName: text('agentName'),
      agentModel: text('agentModel'),
      agentEffort: agent.agentEffort,
      agentConcurrency,
      agentMaxTurns: maxTurns >= 1 ? Math.round(maxTurns) : null,
      agentConflictConcurrency,
      ...fixRuns,
      agentEnabled: data.get('agentEnabled') === 'on',
      agentBacklog: data.get('agentBacklog') === 'on',
      agentAllSkills: data.get('agentAllSkills') === 'on',
      agentDocker: data.get('agentDocker') === 'on',
      // The merge settings only act on GitHub pull requests: a local board hides them and keeps their stored values.
      ...(localRepo
        ? {}
        : {
            autoMerge: data.get('autoMerge') === 'on',
            mergeMethod: mergeMethod === NONE ? null : (mergeMethod as MergeMethod),
            ignoreBillingFailures: data.get('ignoreBillingFailures') === 'on',
            deleteMergedBranches: data.get('deleteMergedBranches') === 'on',
          }),
      archiveDoneDays: archiveDays >= 1 ? Math.round(archiveDays) : null,
      approvalSize: approvalSize === NONE ? null : (approvalSize as TicketSize),
      notifyUrl: text('notifyUrl'),
    })
    setSaving(false)
    if (saved) onClose()
  }

  return (
    // Relative, so hidden absolutely placed elements (an sr-only legend, the selects' native fallbacks) stay inside the
    // scrolling page instead of making the whole document scroll under the header when a section link is followed.
    <main ref={page} className="relative min-h-0 flex-1 overflow-y-auto">
      <form ref={form} onSubmit={submit} className="flex min-h-full flex-col">
        <div
          className={cn(
            PAGE_WIDTH,
            'grid flex-1 content-start gap-x-8 gap-y-6 py-6 lg:grid-cols-[11rem_minmax(0,1fr)]',
          )}
        >
          {header && <div className="lg:col-start-2">{header}</div>}
          <SectionNav active={section} badges={badges} />
          <div className="grid gap-12 lg:col-start-2 lg:row-start-2">
            <Section id="general" title="General">
              <div className="grid gap-2">
                <Label htmlFor="board-settings-name">Name</Label>
                <Input id="board-settings-name" name="name" required defaultValue={detail.board.name} />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="board-settings-description">Description</Label>
                <Textarea
                  id="board-settings-description"
                  name="description"
                  rows={6}
                  className="min-h-32"
                  defaultValue={detail.board.description}
                  placeholder="What is this board for? Conventions for agents?"
                />
                <Hint>
                  Agents read it with the board: say what the board is for and the conventions every ticket on it should
                  follow.
                </Hint>
              </div>
              <div className="grid gap-2">
                <Label htmlFor="board-settings-notify">Notify at</Label>
                <Input
                  id="board-settings-notify"
                  name="notifyUrl"
                  type="url"
                  defaultValue={detail.board.notifyUrl ?? ''}
                  placeholder="https://ntfy.sh/your-topic"
                />
                <Hint>
                  An ntfy topic, Discord webhook or any webhook URL (sent JSON), notified when a ticket needs you. Empty
                  sends nothing.
                </Hint>
              </div>
            </Section>

            <Section
              id="pull-requests"
              title="Pull requests"
              description="Tickets move to the done column on their own once their pull request is merged."
            >
              <div className="grid gap-3">
                <div className="grid gap-2">
                  <Label id="board-settings-repo-kind">Repository</Label>
                  <ToggleGroup
                    type="single"
                    variant="outline"
                    size="sm"
                    value={localRepo ? 'local' : 'github'}
                    onValueChange={(value) => value && setLocalRepo(value === 'local')}
                    aria-labelledby="board-settings-repo-kind"
                    className="w-full"
                  >
                    <ToggleGroupItem value="github" className="flex-1">
                      GitHub
                    </ToggleGroupItem>
                    <ToggleGroupItem value="local" className="flex-1">
                      Local folder
                    </ToggleGroupItem>
                  </ToggleGroup>
                </div>
                <div className="grid gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="board-settings-repo">{localRepo ? 'Path on this machine' : 'owner/name'}</Label>
                    {!localRepo && (
                      <Button
                        type="button"
                        variant="link"
                        size="xs"
                        className="h-auto p-0"
                        disabled={!signedIn}
                        title={signedIn ? 'Create a repository on GitHub for this board' : 'Sign in to GitHub first'}
                        onClick={() => setCreatingRepo(true)}
                      >
                        <PlusIcon />
                        New
                      </Button>
                    )}
                  </div>
                  {localRepo ? (
                    <Input
                      id="board-settings-repo"
                      name="localRepoPath"
                      value={localRepoPath}
                      onChange={(event) => setLocalRepoPath(event.target.value)}
                      placeholder="~/Projects/name"
                      pattern="\s*(/|~/)\S.*"
                      maxLength={1000}
                      title="An absolute path, or one starting with ~/"
                    />
                  ) : (
                    <Input
                      id="board-settings-repo"
                      name="githubRepo"
                      value={githubRepo}
                      onChange={(event) => changeGithubRepo(event.target.value)}
                      placeholder="owner/name"
                      pattern="[\w.\-]+/[\w.\-]+"
                      title="owner/name"
                    />
                  )}
                  <Hint>The agent clones this repository and opens its pull requests there.</Hint>
                  {!localRepo && <GitHubStatus />}
                </div>
              </div>

              <Group title="Columns">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="board-settings-review">Review column</Label>
                    <ColumnSelect id="board-settings-review" name="reviewColumn" value={detail.board.reviewColumnId} />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="board-settings-done">Done column</Label>
                    <ColumnSelect id="board-settings-done" name="doneColumn" value={detail.board.doneColumnId} />
                  </div>
                </div>
                <div className="grid gap-1">
                  <div className="flex items-center gap-2 text-sm">
                    <Label htmlFor="board-settings-archive" className="font-normal">
                      Archive done tickets after
                    </Label>
                    <Input
                      id="board-settings-archive"
                      name="archiveDoneDays"
                      type="number"
                      min={1}
                      max={3650}
                      step={1}
                      defaultValue={detail.board.archiveDoneDays ?? ''}
                      placeholder="never"
                      className="h-7 w-20"
                    />
                    days
                  </div>
                  <Hint>
                    Hides them from the board and from agents; Search and Filter still find them. Empty keeps them all.
                  </Hint>
                </div>
              </Group>

              <Group title="Merging">
                {localRepo ? (
                  <Hint>Local pull requests are merged from their page on the board.</Hint>
                ) : (
                  <>
                    <div className="grid gap-2">
                      <Label htmlFor="board-settings-merge-method">Merge method</Label>
                      <Select name="mergeMethod" defaultValue={detail.board.mergeMethod ?? NONE}>
                        <SelectTrigger id="board-settings-merge-method" className="w-full sm:w-72">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NONE}>First one the repository allows</SelectItem>
                          {MERGE_METHODS.map((method) => (
                            <SelectItem key={method} value={method}>
                              {MERGE_METHOD_LABELS[method]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Hint>
                        For auto-merge, Merge all and the merge button on cards. A method the repository doesn't allow
                        falls back to the first one it does.
                      </Hint>
                    </div>
                    <CheckboxField
                      name="autoMerge"
                      label="Merge ready pull requests automatically"
                      checked={autoMerge}
                      onChange={setAutoMerge}
                    >
                      Once checks pass, there are no conflicts and the ticket's checklist is done, as Merge all does.
                    </CheckboxField>
                    <CheckboxField
                      name="ignoreBillingFailures"
                      label="Ignore checks that failed because of billing"
                      defaultChecked={detail.board.ignoreBillingFailures}
                    >
                      Counts checks that never ran because of a GitHub billing limit as passed.
                    </CheckboxField>
                    <CheckboxField
                      name="deleteMergedBranches"
                      label="Delete branches after merge"
                      checked={deleteMergedBranches}
                      onChange={setDeleteMergedBranches}
                    >
                      Deletes the branch on GitHub once merged; never the default branch, a fork's or one with newer
                      commits.
                    </CheckboxField>
                  </>
                )}
              </Group>
            </Section>

            <Section
              id="agent"
              title="Agent"
              description="The agent service claims this board's tickets, opens pull requests and answers review feedback, running Claude Code without permission prompts."
            >
              <CheckboxField
                name="agentEnabled"
                label={<span className="font-medium">Run the agent on this board</span>}
                defaultChecked={detail.board.agentEnabled}
                onChange={changeAgentEnabled}
              >
                {(localRepo ? !localRepoPath.trim() : !githubRepo.trim()) && (
                  <>It needs a repository: set one under Pull requests.</>
                )}
              </CheckboxField>

              <Group title="Model">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor="board-settings-agent-model">Model</Label>
                    <Input
                      id="board-settings-agent-model"
                      name="agentModel"
                      defaultValue={detail.board.agentModel ?? ''}
                      placeholder={AGENT_DEFAULTS.model}
                      pattern="[\w.:\[\]\-]+(/[\w.:\[\]\-]+)*"
                      maxLength={100}
                      title="A model alias or name, e.g. opus, claude-opus-5-5 or qwen3-coder:30b"
                      onChange={(event) => setAgent({ ...agent, agentModel: event.target.value.trim() || null })}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor="board-settings-agent-effort">Effort</Label>
                    <Select
                      value={agent.agentEffort ?? DEFAULT_EFFORT}
                      onValueChange={(value) =>
                        setAgent({ ...agent, agentEffort: value === DEFAULT_EFFORT ? null : (value as AgentEffort) })
                      }
                    >
                      <SelectTrigger id="board-settings-agent-effort" className="w-full">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={DEFAULT_EFFORT}>Default ({AGENT_DEFAULTS.effort})</SelectItem>
                        {AGENT_EFFORTS.map((effort) => (
                          <SelectItem key={effort} value={effort}>
                            {effort}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <Hint>
                  Claims tickets as <code>{agentWorkerName(agent)}</code>. For local or other providers' models, see
                  docs/agents.md.
                </Hint>
              </Group>

              <Group title="Capacity">
                <div className="grid content-start gap-2">
                  <Label htmlFor="board-settings-agent-concurrency">Parallel runs</Label>
                  <Select
                    value={String(agentConcurrency ?? DEFAULT_CONCURRENCY)}
                    onValueChange={(value) => setAgentConcurrency(value === DEFAULT_CONCURRENCY ? null : Number(value))}
                  >
                    <SelectTrigger id="board-settings-agent-concurrency" className="w-full sm:w-72">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={DEFAULT_CONCURRENCY}>Default ({AGENT_DEFAULTS.concurrency})</SelectItem>
                      {Array.from({ length: AGENT_MAX_CONCURRENCY }, (_, index) => String(index + 1)).map((count) => (
                        <SelectItem key={count} value={count}>
                          {count}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Hint>Tickets worked at once, each in its own worktree.</Hint>
                </div>
              </Group>

              <Group title="Picking tickets">
                <CheckboxField
                  name="agentBacklog"
                  label="Take tickets from Backlog when Todo is empty"
                  checked={agentBacklog}
                  onChange={setAgentBacklog}
                >
                  {hasBacklog
                    ? 'Highest priority first, from either column.'
                    : 'This board has no column named Backlog.'}
                </CheckboxField>
                <div className="grid gap-2">
                  <Label htmlFor="board-settings-approval">Wait for approval of the plan on</Label>
                  <Select name="approvalSize" defaultValue={detail.board.approvalSize ?? NONE}>
                    <SelectTrigger id="board-settings-approval" className="w-full sm:w-72">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE}>No tickets</SelectItem>
                      {[...TICKET_SIZES].reverse().map((size) => (
                        <SelectItem key={size} value={size}>
                          {APPROVAL_CHOICES[size]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Hint>
                    The agent first posts a plan sized S, M or L; tickets of these sizes wait for your approval.
                  </Hint>
                </div>
              </Group>
              <JevFieldset value={jev} onChange={setJev} disabled={!hasTypesafeKey} />

              {/* Fields that stay at their defaults on most boards; open when one of them doesn't. */}
              <details
                open={advancedOpen}
                data-testid="board-settings-agent-advanced"
                className="rounded-md border p-3 [&>div]:mt-4"
              >
                <summary className="cursor-pointer text-sm font-medium">Advanced</summary>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="grid content-start gap-2">
                    <Label htmlFor="board-settings-agent-name">Agent name</Label>
                    <Input
                      id="board-settings-agent-name"
                      name="agentName"
                      defaultValue={detail.board.agentName ?? ''}
                      placeholder={AGENT_DEFAULTS.name}
                      pattern="[\w.\-]{1,64}"
                      onChange={(event) => setAgent({ ...agent, agentName: event.target.value.trim() || null })}
                    />
                    <Hint>The first part of the name it claims tickets as.</Hint>
                  </div>
                  <div className="grid content-start gap-2">
                    <Label htmlFor="board-settings-agent-max-turns">Max turns per run</Label>
                    <Input
                      id="board-settings-agent-max-turns"
                      name="agentMaxTurns"
                      type="number"
                      min={1}
                      max={10000}
                      step={1}
                      defaultValue={detail.board.agentMaxTurns ?? ''}
                      placeholder="no limit"
                    />
                  </div>
                  <div className="grid content-start gap-2 sm:col-span-2">
                    <Label htmlFor="board-settings-agent-conflict-concurrency">Parallel conflict fixes</Label>
                    <Select
                      value={String(agentConflictConcurrency ?? DEFAULT_CONCURRENCY)}
                      onValueChange={(value) =>
                        setAgentConflictConcurrency(value === DEFAULT_CONCURRENCY ? null : Number(value))
                      }
                    >
                      <SelectTrigger id="board-settings-agent-conflict-concurrency" className="w-full sm:w-72">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={DEFAULT_CONCURRENCY}>
                          Default ({AGENT_DEFAULTS.conflictConcurrency})
                        </SelectItem>
                        {Array.from({ length: AGENT_MAX_CONCURRENCY + 1 }, (_, index) => String(index)).map((count) => (
                          <SelectItem key={count} value={count}>
                            {count === '0' ? 'None' : count}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Hint>Extra runs that only fix merge conflicts, beside the parallel runs.</Hint>
                  </div>
                  <FixRunFields
                    id="conflict"
                    label="Conflict fix"
                    model={fixRuns.agentConflictModel}
                    effort={fixRuns.agentConflictEffort}
                    defaults={{ model: AGENT_DEFAULTS.conflictModel, effort: AGENT_DEFAULTS.conflictEffort }}
                    onChange={(model, effort) =>
                      setFixRuns({ ...fixRuns, agentConflictModel: model, agentConflictEffort: effort })
                    }
                  />
                  <FixRunFields
                    id="ci"
                    label="CI fix"
                    model={fixRuns.agentCiModel}
                    effort={fixRuns.agentCiEffort}
                    defaults={{ model: AGENT_DEFAULTS.ciModel, effort: AGENT_DEFAULTS.ciEffort }}
                    onChange={(model, effort) => setFixRuns({ ...fixRuns, agentCiModel: model, agentCiEffort: effort })}
                  />
                  <p className="text-xs text-muted-foreground sm:col-span-2">
                    Used instead of the ticket's model and effort for runs that only fix conflicts or failing CI.
                  </p>
                </div>
                <div className="grid gap-3">
                  <CheckboxField
                    name="agentAllSkills"
                    label="Load all skills in agent runs"
                    defaultChecked={detail.board.agentAllSkills}
                  >
                    Off: runs get only the ultrakanban skill and the repository's own. Each skill listed costs tokens.
                  </CheckboxField>
                  <CheckboxField
                    name="agentDocker"
                    label="Run the agent in Docker containers"
                    defaultChecked={detail.board.agentDocker}
                  >
                    Each run works in a throwaway container instead of on the machine. Needs Docker.
                  </CheckboxField>
                </div>
              </details>
            </Section>
          </div>
        </div>

        <div className="sticky bottom-0 z-10 border-t bg-background">
          <div className={cn(PAGE_WIDTH, 'flex justify-end gap-2 py-3')}>
            <Button type="button" variant="ghost" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </div>
        </div>
        <CreateGitHubRepoDialog open={creatingRepo} onOpenChange={setCreatingRepo} onCreated={changeGithubRepo} />
      </form>
    </main>
  )
}

/** Whether a section's feature is on, next to its name in the navigation. */
function StatusBadge({ on }: { on: boolean }) {
  return (
    <span
      className={cn(
        'rounded-full px-1.5 text-[10px] leading-4 font-medium',
        on ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400' : 'bg-muted-foreground/10',
      )}
    >
      {on ? 'On' : 'Off'}
    </span>
  )
}
