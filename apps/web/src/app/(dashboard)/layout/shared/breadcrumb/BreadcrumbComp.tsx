"use client";

import type { ReactNode } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";

type Crumb = {
  to?: string;
  title: string;
};

interface BreadcrumbCompProps {
  title: string;
  subtitle?: string;
  items?: Crumb[];
  actions?: ReactNode;
}

export default function BreadcrumbComp({
  title,
  subtitle,
  items = [],
  actions,
}: BreadcrumbCompProps) {
  const crumbs =
    items.length > 0
      ? items
      : [{ to: "/admin", title: "Admin" }, { title }];

  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-border/80 pb-5">
      <div className="min-w-0">
        <ol
          className="mb-1.5 flex items-center flex-wrap gap-1 text-xs text-darklink"
          aria-label="Breadcrumb"
        >
          {crumbs.map((item, index) => {
            const isLast = index === crumbs.length - 1;
            return (
              <li key={`${item.title}-${index}`} className="flex items-center gap-1">
                {index > 0 ? (
                  <Icon
                    icon="solar:alt-arrow-right-linear"
                    height={13}
                    width={13}
                    className="opacity-60"
                    aria-hidden
                  />
                ) : null}
                {item.to && !isLast ? (
                  <Link
                    className="hover:text-primary transition-colors"
                    href={item.to}
                  >
                    {item.title}
                  </Link>
                ) : (
                  <span
                    className={isLast ? "font-medium text-dark dark:text-white" : ""}
                    aria-current={isLast ? "page" : undefined}
                  >
                    {item.title}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <h1 className="text-2xl font-semibold tracking-tight text-dark dark:text-white">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 text-sm text-darklink max-w-2xl">{subtitle}</p>
        ) : null}
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2">{actions}</div>
      ) : null}
    </div>
  );
}
