"use client";

import Link from "next/link";
import BrandMark from "@/components/shared/BrandMark";

export default function FullLogo() {
  return (
    <Link href="/" className="flex items-center gap-2.5 no-underline">
      <span className="inline-flex h-8 w-8 items-center justify-center rounded-xl bg-brand-navy text-on-brand-navy shadow-2xs ring-1 ring-black/5 dark:ring-white/10">
        <BrandMark tone="on-brand" decorative className="h-5 w-5" />
      </span>
      <span className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tracking-tight">
        Switchboard
      </span>
    </Link>
  );
}
