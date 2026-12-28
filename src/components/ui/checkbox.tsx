import { Checkbox as CheckboxPrimitive } from '@base-ui/react/checkbox'
import { Check, Minus } from 'lucide-react'
import { cn } from '../../lib/utils'

export function Checkbox({ className, ...props }: CheckboxPrimitive.Root.Props) {
  const Indicator = props.indeterminate ? Minus : Check
  return (
    <CheckboxPrimitive.Root
      data-slot="checkbox"
      className={cn(
        'relative flex size-4 shrink-0 cursor-pointer items-center justify-center rounded-[6px] border border-foreground/40 transition-colors outline-none after:absolute after:-inset-[3px] hover:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 data-checked:border-accent data-checked:bg-accent data-checked:text-primary-foreground data-indeterminate:border-accent data-indeterminate:bg-accent data-indeterminate:text-primary-foreground data-disabled:cursor-default data-disabled:opacity-50',
        className,
      )}
      {...props}
    >
      <CheckboxPrimitive.Indicator data-slot="checkbox-indicator" className="grid place-content-center">
        <Indicator size={14} strokeWidth={2.6} />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  )
}
