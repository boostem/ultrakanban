import { useQueryClient } from '@tanstack/react-query'
import {
  CloudDownloadIcon,
  type LucideIcon,
  PowerIcon,
  PowerOffIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
  Trash2Icon,
} from 'lucide-react'
import { useState } from 'react'
import { toast } from 'sonner'
import type { SkillDetail } from '@shared/domain'
import { ConfirmDialog } from '@/components/common/ConfirmDialog'
import { Button } from '@/components/ui/button'
import { queryKeys } from '@/hooks/queries'
import { api, errorMessage } from '@/lib/api'
import { type SkillAction, skillActions, unusedReason } from '@/lib/skills'
import { SkillFindings } from './SkillFindings'

const BUTTONS: Record<SkillAction, { label: string; icon: LucideIcon }> = {
  turnOff: { label: 'Turn off', icon: PowerOffIcon },
  turnOn: { label: 'Turn on', icon: PowerIcon },
  allow: { label: 'Use anyway', icon: ShieldAlertIcon },
  checkUpdate: { label: 'Check for update', icon: CloudDownloadIcon },
  rescan: { label: 'Scan again', icon: RefreshCwIcon },
  delete: { label: 'Delete from library', icon: Trash2Icon },
}

/** What a person can do with a skill. The library is one for all boards, and so is every change to it. */
export function SkillActions({ skill }: { skill: SkillDetail }) {
  const queryClient = useQueryClient()
  const [confirming, setConfirming] = useState<'allow' | 'delete' | null>(null)
  const [busy, setBusy] = useState(false)
  const confirmProps = (action: 'allow' | 'delete') => ({
    open: confirming === action,
    onOpenChange: (open: boolean) => setConfirming(open ? action : null),
  })

  // The change event only reaches boards whose tickets got the skill, so the library is refetched here too.
  const run = async <T,>(request: () => Promise<T>, done: (result: T) => string) => {
    setBusy(true)
    try {
      toast.success(done(await request()))
    } catch (error) {
      toast.error(errorMessage(error))
    }
    setBusy(false)
    void queryClient.invalidateQueries({ queryKey: queryKeys.allSkills })
  }

  const act = (action: SkillAction) => {
    const name = `“${skill.name}”`
    if (action === 'allow' || action === 'delete') return setConfirming(action)
    if (action === 'rescan') {
      return void run(
        () => api.changeSkill(skill.id, { rescan: true }),
        () => `${name} will be scanned again`,
      )
    }
    if (action === 'checkUpdate') {
      return void run(
        () => api.changeSkill(skill.id, { checkUpdate: true }),
        () => `${name} will be checked for a newer version`,
      )
    }
    const enabled = action === 'turnOn'
    void run(
      () => api.changeSkill(skill.id, { enabled }),
      // Turned back on, a skill whose scan isn't SAFE is still not used.
      (changed) => {
        const reason = enabled ? unusedReason(changed) : null
        const turned = `Turned ${enabled ? 'on' : 'off'} ${name} on every board`
        return reason ? `${turned}. Not used: ${reason}` : turned
      },
    )
  }

  return (
    <div className="grid gap-1.5">
      <div className="flex flex-wrap gap-2">
        {skillActions(skill).map((action) => {
          const { label, icon: Icon } = BUTTONS[action]
          return (
            <Button
              key={action}
              variant={action === 'delete' ? 'destructive' : 'outline'}
              size="sm"
              disabled={busy}
              onClick={() => act(action)}
            >
              <Icon />
              {label}
            </Button>
          )
        })}
      </div>
      <p className="text-xs text-muted-foreground">The library is shared: this applies to every board.</p>
      <ConfirmDialog
        {...confirmProps('allow')}
        title={`Use “${skill.name}” anyway?`}
        description={`The scan said ${skill.scan?.verdict ?? 'nothing'}, so it isn’t used. Using it anyway lets the tickets of every board get it, until its content changes.`}
        confirmLabel="Use anyway"
        onConfirm={() =>
          void run(
            () => api.changeSkill(skill.id, { allow: true }),
            () => `“${skill.name}” is now used`,
          )
        }
      >
        <div className="max-h-[40dvh] min-w-0 overflow-y-auto">
          <SkillFindings findings={skill.scan?.findings ?? []} />
        </div>
      </ConfirmDialog>
      <ConfirmDialog
        {...confirmProps('delete')}
        title={`Delete “${skill.name}” from the library?`}
        description="It is removed for every board, along with which tickets got it. A later search may fetch it again."
        confirmLabel="Delete from library"
        onConfirm={() =>
          void run(
            () => api.deleteSkill(skill.id),
            () => `Deleted “${skill.name}”`,
          )
        }
      />
    </div>
  )
}
