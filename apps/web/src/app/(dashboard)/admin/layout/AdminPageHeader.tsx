"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import AdminSectionNav from "./AdminSectionNav";

type AdminPageHeaderProps = {
  title: string;
  subtitle?: string;
  actions?: ReactNode;
};

export default function AdminPageHeader({
  title,
  subtitle,
  actions,
}: AdminPageHeaderProps) {
  const headerRef = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const node = headerRef.current;
    if (!node) return;
    const apply = () => {
      document.documentElement.style.setProperty(
        "--admin-header-h",
        `${Math.ceil(node.getBoundingClientRect().height)}px`,
      );
    };
    apply();
    const observer = new ResizeObserver(apply);
    observer.observe(node);
    return () => {
      observer.disconnect();
      document.documentElement.style.removeProperty("--admin-header-h");
    };
  }, []);

  return (
    <header
      ref={headerRef}
      className="sticky top-0 z-20 -mx-5 sm:-mx-8 px-5 sm:px-8 pt-1 pb-3 bg-[color-mix(in_oklab,var(--color-light-background)_88%,transparent)] dark:bg-[color-mix(in_oklab,var(--color-dark-background)_88%,transparent)] backdrop-blur-md border-b border-light-outline-variant/50 dark:border-dark-outline-variant/50"
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <p className="font-label text-label-sm uppercase tracking-wide text-light-on-surface-variant dark:text-dark-on-surface-variant">
            Admin
          </p>
          <h1 className="font-headline text-headline-lg text-light-on-surface dark:text-dark-on-surface tracking-tight">
            {title}
          </h1>
          {subtitle ? (
            <p className="mt-1 font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {subtitle}
            </p>
          ) : null}
        </div>
        {actions ? (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        ) : null}
      </div>
      <div className="mt-3">
        <AdminSectionNav />
      </div>
    </header>
  );
}
