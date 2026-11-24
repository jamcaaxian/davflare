import { cn } from "@/lib/utils"

/** Pill-shaped single choice (a radio group): the active chip is raised in the primary colour. */
export function ChoiceChips<T extends string>({
  value,
  onValueChange,
  options,
  label,
  className,
}: {
  value: T
  onValueChange: (value: T) => void
  options: readonly { value: T; label: string }[]
  label: string
  className?: string
}) {
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className={cn("flex flex-wrap gap-2", className)}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          role="radio"
          aria-checked={value === option.value}
          onClick={() => onValueChange(option.value)}
          className={cn(
            "h-9 rounded-full px-3.5 text-sm font-medium transition-[background-color,color,box-shadow] duration-150 outline-none",
            "focus-visible:ring-3 focus-visible:ring-ring/30",
            value === option.value
              ? "bg-primary text-primary-foreground shadow-card"
              : "bg-muted text-muted-foreground hover-device:hover:bg-accent hover-device:hover:text-foreground"
          )}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
