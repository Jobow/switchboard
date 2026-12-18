"use client";

import { useState } from "react";
import Link from "next/link";
import { useTheme } from "next-themes";
import { Icon } from "@iconify/react";
import FullLogo from "@/app/(dashboard)/layout/shared/logo/FullLogo";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { useApp } from "@/context/AppContext";
import AdminSidebar from "./AdminSidebar";

export default function AdminHeader() {
  const { user, statusLabel, setSettingsOpen } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-ld bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              className="xl:hidden inline-flex h-10 w-10 items-center justify-center rounded-full text-link dark:text-darklink hover:bg-lightprimary hover:text-primary"
              aria-label="Open admin menu"
              onClick={() => setMobileOpen(true)}
            >
              <Icon icon="tabler:menu-2" height={20} width={20} />
            </button>
            <div className="xl:hidden">
              <FullLogo />
            </div>
            <div className="hidden sm:flex items-center gap-2 min-w-0">
              <h1 className="text-base font-semibold text-dark dark:text-white truncate">
                Administration
              </h1>
              <Badge variant="lightPrimary" className="capitalize">
                {user?.role || "ops"}
              </Badge>
              <span className="hidden md:inline text-xs text-darklink truncate">
                Status · {statusLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2">
            <Button variant="ghostprimary" size="sm" asChild>
              <Link href="/">
                <Icon icon="solar:chat-round-line-linear" height={18} />
                <span className="hidden sm:inline">Chat</span>
              </Link>
            </Button>
            <button
              type="button"
              aria-label="Toggle color theme"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full text-link dark:text-darklink hover:bg-lightprimary hover:text-primary"
              onClick={() =>
                setTheme(resolvedTheme === "dark" ? "light" : "dark")
              }
            >
              <Icon
                icon={
                  resolvedTheme === "dark"
                    ? "solar:sun-bold-duotone"
                    : "tabler:moon"
                }
                height={18}
                width={18}
              />
            </button>
            <button
              type="button"
              aria-label="Account"
              title={user?.username || "Account"}
              onClick={() => setSettingsOpen(true)}
              className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-lightprimary text-primary font-semibold text-sm"
            >
              {(user?.username || "?").slice(0, 1).toUpperCase()}
            </button>
          </div>
        </div>
      </header>

      <Sheet open={mobileOpen} onOpenChange={setMobileOpen}>
        <SheetContent side="left" className="w-[280px] p-0 sm:max-w-[280px]">
          <SheetHeader className="sr-only">
            <SheetTitle>Admin navigation</SheetTitle>
          </SheetHeader>
          <AdminSidebar onNavigate={() => setMobileOpen(false)} />
        </SheetContent>
      </Sheet>
    </>
  );
}
