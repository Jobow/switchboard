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
import ColorThemePicker from "@/components/shared/ColorThemePicker";

export default function AdminHeader() {
  const { user, statusLabel, setSettingsOpen } = useApp();
  const { resolvedTheme, setTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);

  const healthy =
    statusLabel === "ok" ||
    statusLabel === "ready" ||
    statusLabel.includes("local") ||
    statusLabel.includes("cloud");

  return (
    <>
      <header className="sticky top-0 z-20 border-b border-border bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/80">
        <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              className="xl:hidden inline-flex h-10 w-10 items-center justify-center rounded-xl text-link dark:text-darklink hover:bg-lightprimary hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              aria-label="Open admin menu"
              onClick={() => setMobileOpen(true)}
            >
              <Icon icon="tabler:menu-2" height={20} width={20} />
            </button>
            <div className="xl:hidden">
              <FullLogo />
            </div>
            <div className="hidden sm:flex items-center gap-2.5 min-w-0">
              <span className="text-base font-semibold text-dark dark:text-white truncate">
                Administration
              </span>
              <Badge variant="lightPrimary" className="capitalize">
                {user?.role || "ops"}
              </Badge>
              <span className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-muted/40 px-2.5 py-0.5 text-xs text-darklink truncate">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${healthy ? "bg-success" : "bg-warning"}`}
                  aria-hidden
                />
                {statusLabel}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <Button variant="ghostprimary" size="sm" asChild>
              <Link href="/">
                <Icon icon="solar:chat-round-line-linear" height={18} />
                <span className="hidden sm:inline">Chat</span>
              </Link>
            </Button>
            <ColorThemePicker variant="icon" align="end" />
            <button
              type="button"
              aria-label="Toggle color theme"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl text-link dark:text-darklink hover:bg-lightprimary hover:text-primary transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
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
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-lightprimary text-primary font-semibold text-sm ring-1 ring-primary/20 hover:ring-primary/40 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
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
