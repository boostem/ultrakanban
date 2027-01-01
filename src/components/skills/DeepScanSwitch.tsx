import { useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { toast } from 'sonner'
import type { SkillSettings } from '@shared/domain'
import { Switch } from '@/components/ui/switch'
import { queryKeys, useSkillSettings } from '@/hooks/queries'
import { api, errorMessage } from '@/lib/api'

/** The library's "Deep scan" setting (see `SkillSettings`), one for every board. */
export function DeepScanSwitch() {
  const id = useId()
  const queryClient = useQueryClient()
  const settings = useSkillSettings()
  const [saving, setSaving] = useState<boolean | null>(null)

  const change = async (deepScan: boolean) => {
    setSaving(deepScan)
    try {
      const saved = await api.setSkillSettings({ deepScan })
      await queryClient.cancelQueries({ queryKey: queryKeys.skillSettings })
      queryClient.setQueryData<SkillSettings>(queryKeys.skillSettings, saved)
    } catch (error) {
      toast.error(errorMessage(error))
    }
    setSaving(null)
  }

  return (
    <div className="flex items-start justify-between gap-4 rounded-md border px-3 py-2">
      <div className="grid gap-0.5">
        <label htmlFor={id} className="text-sm font-medium">
          Deep scan
        </label>
        <p id={`${id}-hint`} className="text-xs text-muted-foreground">
          Claude reads each new skill once, after the static scan and before the skill is used. Uses a little Claude
          usage per new skill. Applies to every board.
        </p>
        {settings.isError && <p className="text-xs text-destructive">{errorMessage(settings.error)}</p>}
      </div>
      <Switch
        id={id}
        aria-describedby={`${id}-hint`}
        checked={saving ?? settings.data?.deepScan ?? false}
        disabled={!settings.data}
        // Not disabled while it saves, which would drop the keyboard's focus.
        aria-disabled={saving !== null}
        onCheckedChange={(checked) => {
          if (saving === null) void change(checked)
        }}
      />
    </div>
  )
}
