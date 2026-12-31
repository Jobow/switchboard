import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn(
        "animate-pulse rounded-xl bg-light-surface-container dark:bg-dark-surface-container",
        className,
      )}
      {...props}
    />
  )
}

export { Skeleton }
