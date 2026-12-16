"use client";

import { AppProvider, useApp } from "@/context/AppContext";
import AuthScreen from "@/components/apps/chat/AuthScreen";
import RoutingDialog from "@/components/apps/chat/RoutingDialog";
import SettingsDialog from "@/components/apps/chat/SettingsDialog";
import Toast from "@/components/shared/Toast";
import AppHeader from "./layout/header/AppHeader";

function Shell({ children }: { children: React.ReactNode }) {
  const { user, authReady } = useApp();
  if (!authReady) {
    return (
      <div className="h-dvh grid place-items-center bg-light-background dark:bg-dark-background">
        <div className="flex flex-col items-center gap-3 text-center px-6">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-full bg-brand-navy text-on-brand-navy font-title text-title-md">
            S
          </span>
          <p className="font-headline text-headline-sm text-light-on-surface dark:text-dark-on-surface tracking-tight">
            Switchboard
          </p>
          <p className="font-body text-body-sm text-light-on-surface-variant dark:text-dark-on-surface-variant inline-flex items-center gap-2">
            <span
              className="material-symbols-outlined text-base animate-spin"
              aria-hidden
            >
              progress_activity
            </span>
            Loading your LAN session…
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
  return (
    <>
      <div className="h-dvh overflow-hidden flex flex-col bg-light-background dark:bg-dark-background text-light-on-background dark:text-dark-on-background">
        <AppHeader />
        <main className="flex-1 flex flex-col p-4 lg:p-6 gap-3 min-w-0 min-h-0">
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
