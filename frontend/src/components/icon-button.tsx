import type { ComponentProps } from "react"
import { Tooltip } from "radix-ui"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"

type IconButtonProps = Omit<ComponentProps<typeof Button>, "aria-label"> & {
  label: string
  tooltip?: string
}

export function IconButton({ label, tooltip = label, variant = "ghost", size = "icon-lg", type = "button", className, ...props }: IconButtonProps) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger asChild>
        <Button type={type} size={size} variant={variant} aria-label={label}
          className={cn("icon-action rounded-lg", className)} {...props} />
      </Tooltip.Trigger>
      <Tooltip.Portal>
        <Tooltip.Content className="action-tooltip" sideOffset={6} collisionPadding={8}>{tooltip}</Tooltip.Content>
      </Tooltip.Portal>
    </Tooltip.Root>
  )
}
