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
    <div className="flex h-full flex-col bg-background shadow-boxShadow">
      <div className="px-5 py-5 border-b border-ld">
        <FullLogo />
        <p className="mt-2 text-xs font-semibold uppercase tracking-wide text-darklink">
          Host admin
        </p>
      </div>

      <nav className="flex-1 overflow-y-auto px-4 py-5" aria-label="Admin">
        {ADMIN_NAV.map((section) => (
          <div key={section.heading} className="mb-5">
            <p className="mb-2 px-3 text-xs font-bold uppercase leading-5 tracking-wide text-charcoal dark:text-darklink">
              {section.heading}
            </p>
            <ul className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const active = isAdminNavActive(pathname, item);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-3 rounded-3xl px-3 py-2.5 text-sm transition-colors",
                        active
                          ? "bg-lightprimary text-primary font-medium"
                          : "text-link dark:text-darklink hover:bg-lightprimary hover:text-primary",
                      )}
                    >
                      <Icon icon={item.icon} height={20} width={20} />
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
