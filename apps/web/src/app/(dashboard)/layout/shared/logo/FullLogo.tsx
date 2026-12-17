"use client";

import Link from "next/link";

export default function FullLogo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 no-underline">
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-full bg-light-primary-soft text-light-on-primary-soft dark:bg-dark-primary-soft dark:text-dark-on-primary-soft font-headline text-sm tracking-tight">
        S
      </span>
      <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tracking-tight">
        Switchboard
      </span>
    </Link>
  );
}
