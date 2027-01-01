import { useQueryClient } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { type FormEvent, useId, useState } from 'react'
import { toast } from 'sonner'
import type { SkillSummary } from '@shared/domain'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { queryKeys, useBoards } from '@/hooks/queries'
import { api, errorMessage } from '@/lib/api'
import { addedNote, parseSkillSource } from '@/lib/skills'

/**
 * Puts a skill in the library by where it comes from. A loop fetches and scans a new one as it does a found one: adding
 * it is not an approval.
 */
export function AddSkill({
  library,
  onAdded,
}: {
  library: readonly SkillSummary[]
  onAdded: (skillId: string) => void
}) {
  const queryClient = useQueryClient()
  const boards = useBoards()
  const id = useId()
  const [text, setText] = useState('')
  const [invalid, setInvalid] = useState(false)
  const [busy, setBusy] = useState(false)
  // Only the loop of a board with the setting on fetches.
  const nobodyFetches = boards.data?.every((board) => board.archived || !board.agentFindSkills)

  const add = async (event: FormEvent) => {
    event.preventDefault()
    const parsed = parseSkillSource(text)
    if (!parsed) return setInvalid(true)
    setBusy(true)
    try {
      const skill = await api.addSkill(parsed)
      toast.success(
        addedNote(
          skill,
          library.find((known) => known.id === skill.id),
        ),
      )
      setText('')
      onAdded(skill.id)
    } catch (error) {
      toast.error(errorMessage(error))
    }
    setBusy(false)
    // The change event only reaches boards whose tickets got the skill.
    void queryClient.invalidateQueries({ queryKey: queryKeys.allSkills })
  }

  return (
    <form onSubmit={(event) => void add(event)} className="grid gap-1.5">
      <Label htmlFor={id}>Add skill</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setInvalid(false)
          }}
          placeholder="owner/repo@skill or a link"
          autoCapitalize="none"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={invalid}
          aria-describedby={`${id}-hint`}
        />
        <Button type="submit" variant="outline" disabled={busy || !text.trim()}>
          <PlusIcon />
          Add
        </Button>
      </div>
      <div id={`${id}-hint`} className="grid gap-1 text-xs">
        {invalid && (
          <p role="alert" className="text-destructive">
            That doesn’t name a skill. Use owner/repo@skill, owner/repo/skill, or the skills.sh or GitHub link of a
            skill’s folder.
          </p>
        )}
        <p className="text-muted-foreground">It is scanned first, and used only if it scans SAFE.</p>
        {nobodyFetches && (
          <p className="text-amber-700 dark:text-amber-400">
            No board has “Find skills for use cases” on, so a request waits until one does.
          </p>
        )}
      </div>
    </form>
  )
}
