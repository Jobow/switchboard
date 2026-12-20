"use client";

import { usePathname } from "next/navigation";
import { AppProvider, useApp } from "@/context/AppContext";
import AuthScreen from "@/components/apps/chat/AuthScreen";
import RoutingDialog from "@/components/apps/chat/RoutingDialog";
import SettingsDialog from "@/components/apps/chat/SettingsDialog";
import Toast from "@/components/shared/Toast";
import BrandMark from "@/components/shared/BrandMark";
import AppRail from "./layout/AppRail";

function Shell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const { user, authReady } = useApp();
  const inAdmin = pathname.startsWith("/admin");

  if (!authReady) {
    return (
      <div className="h-dvh grid place-items-center sb-atmosphere">
        <div className="flex flex-col items-center gap-3 text-center px-6 sb-fade-in">
          <span className="inline-flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-navy text-on-brand-navy shadow-lg ring-1 ring-white/10">
            <BrandMark tone="on-brand" decorative className="h-9 w-9" />
          </span>
          <p className="font-headline text-headline-md text-light-on-surface dark:text-dark-on-surface tracking-tight">
            Switchboard
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant inline-flex items-center gap-2">
            <span
              className="material-symbols-outlined text-base animate-spin"
              aria-hidden
            >
              progress_activity
            </span>
            Loading your session…
          </p>
        </div>
      </div>
    );
  }
  if (!user) {
    return (
      <>
        <AuthScreen />
        <Toast />
      </>
    );
  }
  if (inAdmin) {
    return (
      <>
        {children}
        <SettingsDialog />
        <RoutingDialog />
        <Toast />
      </>
    );
  }

  return (
    <>
      <div className="h-dvh overflow-hidden flex sb-atmosphere text-light-on-background dark:text-dark-on-background">
        <AppRail />
        <main className="relative flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden">
          {children}
        </main>
      </div>
      <SettingsDialog />
      <RoutingDialog />
      <Toast />
    </>
  );
}

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AppProvider>
      <Shell>{children}</Shell>
    </AppProvider>
  );
}
