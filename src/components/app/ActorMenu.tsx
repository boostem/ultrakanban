import { MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { UserAvatar } from '@/components/common/UserAvatar'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useActor } from '@/hooks/use-actor'
import { type Theme, useTheme } from './theme-context'

const THEMES: { value: Theme; label: string; icon: typeof SunIcon }[] = [
  { value: 'light', label: 'Light', icon: SunIcon },
  { value: 'dark', label: 'Dark', icon: MoonIcon },
  { value: 'system', label: 'System', icon: MonitorIcon },
]

/** Lets the user choose the name used for assignments and activity, and the theme. */
export function ActorMenu() {
  const [actor, setActor] = useActor()
  const { theme, setTheme } = useTheme()

  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label={`Your name and theme: ${actor}`}>
              <UserAvatar name={actor} size="xs" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent>Your name and theme</TooltipContent>
      </Tooltip>
      <PopoverContent align="end" className="grid w-64 gap-2">
        <Label htmlFor="actor-name">Your name</Label>
        <Input
          id="actor-name"
          defaultValue={actor}
          onBlur={(event) => event.currentTarget.value.trim() && setActor(event.currentTarget.value.trim())}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        />
        <p className="text-xs text-muted-foreground">Shown on tickets you’re assigned and in activity logs.</p>
        <Label id="theme-label" className="mt-2">
          Theme
        </Label>
        <ToggleGroup
          type="single"
          variant="outline"
          size="sm"
          value={theme}
          onValueChange={(value) => value && setTheme(value as Theme)}
          aria-labelledby="theme-label"
          className="w-full"
        >
          {THEMES.map(({ value, label, icon: Icon }) => (
            <ToggleGroupItem key={value} value={value} className="flex-1">
              <Icon />
              {label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  )
}
