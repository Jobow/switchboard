"use client";

import { Icon } from "@iconify/react";
import { cn } from "@/lib/utils";
import type { SortState } from "@/lib/dataTable";

type DataTableColumnHeaderProps = {
  columnId: string;
  title: string;
  sortable: boolean;
  sort: SortState | null;
  align?: "start" | "end";
  onToggle: (columnId: string) => void;
};

function sortIcon(direction: SortState["direction"] | null): string {
  if (direction === "asc") return "solar:sort-from-bottom-to-top-linear";
  if (direction === "desc") return "solar:sort-from-top-to-bottom-linear";
  return "solar:sort-linear";
}

export default function DataTableColumnHeader({
  columnId,
  title,
  sortable,
  sort,
  align = "start",
  onToggle,
}: DataTableColumnHeaderProps) {
  if (!sortable) {
    return (
      <span className={cn(align === "end" && "block w-full text-right")}>
        {title}
      </span>
    );
  }

  const direction = sort?.id === columnId ? sort.direction : null;

  return (
    <button
      type="button"
      className={cn(
        "inline-flex items-center gap-1 uppercase tracking-wider text-xs font-semibold text-darklink hover:text-dark dark:hover:text-white",
        align === "end" && "ml-auto",
      )}
      aria-label={
        direction === "asc"
          ? `${title}, sorted ascending`
          : direction === "desc"
            ? `${title}, sorted descending`
            : `${title}, not sorted`
      }
      onClick={() => onToggle(columnId)}
    >
      <span>{title}</span>
      <Icon icon={sortIcon(direction)} height={14} aria-hidden />
    </button>
  );
}
