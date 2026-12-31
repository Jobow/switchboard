"use client";

import { cn } from "@/lib/utils";

interface CardBoxProps {
  children: React.ReactNode;
  className?: string;
}

export default function CardBox({ children, className }: CardBoxProps) {
  return (
    <div
      className={cn(
        "w-full min-w-0 rounded-2xl border border-light-outline-variant/60 dark:border-dark-outline-variant/60 bg-light-surface/90 dark:bg-dark-surface/70 p-4 text-light-on-surface dark:text-dark-on-surface",
        className,
      )}
    >
      {children}
    </div>
  );
}
