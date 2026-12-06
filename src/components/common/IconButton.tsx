import type { ComponentProps, ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'

type IconButtonProps = Omit<ComponentProps<typeof Button>, 'aria-label'> & {
  /** The button's accessible name, also shown as its tooltip unless `tooltip` is given. */
  label: string
  /** A longer hint to show instead of `label`. */
  tooltip?: ReactNode
}

/**
 * An icon-only button with a styled tooltip on hover and keyboard focus. Props and ref pass through to the button, so
 * it works as the child of `DropdownMenuTrigger asChild`, `PopoverTrigger asChild` and `DialogClose asChild`.
 */
export function IconButton({ label, tooltip, variant = 'ghost', size = 'icon-sm', ...props }: IconButtonProps) {
  return (
    <Tooltip>
      {/* Open on keyboard focus only: not when a dialog autofocuses the button or a menu hands focus back after a click. */}
      <TooltipTrigger
        asChild
        onFocus={(event) => !event.currentTarget.matches(':focus-visible') && event.preventDefault()}
      >
        <Button variant={variant} size={size} aria-label={label} {...props} />
      </TooltipTrigger>
      <TooltipContent>{tooltip ?? label}</TooltipContent>
    </Tooltip>
  )
}
