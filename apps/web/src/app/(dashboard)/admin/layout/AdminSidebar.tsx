"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icon } from "@iconify/react";
import FullLogo from "@/app/(dashboard)/layout/shared/logo/FullLogo";
import { cn } from "@/lib/utils";
import { ADMIN_NAV, isAdminNavActive } from "./adminNav";

type AdminSidebarProps = {
  onNavigate?: () => void;
};

export default function AdminSidebar({ onNavigate }: AdminSidebarProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="px-5 py-4 border-b border-border">
        <FullLogo />
        <p className="mt-1.5 text-[11px] font-semibold uppercase tracking-wider text-darklink">
          Host admin
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto px-3.5 py-5" aria-label="Admin">
        {ADMIN_NAV.map((section) => (
          <div key={section.heading} className="mb-6 last:mb-0">
            <p className="mb-2 px-3 text-[11px] font-semibold uppercase leading-5 tracking-wider text-darklink">
              {section.heading}
            </p>
            <ul className="flex flex-col gap-1">
              {section.items.map((item) => {
                const active = isAdminNavActive(pathname, item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40",
                        active
                          ? "bg-lightprimary text-primary font-semibold shadow-2xs ring-1 ring-primary/15"
                          : "text-link dark:text-darklink hover:bg-muted/60 hover:text-dark dark:hover:text-white",
                      )}
                    >
                      <Icon
                        icon={item.icon}
                        height={19}
                        width={19}
                        className={active ? "text-primary" : "opacity-75"}
                      />
                      <span className="truncate">{item.name}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>
    </div>
  );
}
