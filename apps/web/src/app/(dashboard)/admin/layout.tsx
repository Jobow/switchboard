"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { isOpsRole } from "@/lib/api";
import AdminHeader from "./layout/AdminHeader";
import AdminSidebar from "./layout/AdminSidebar";

export default function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const { user, authReady } = useApp();
  const router = useRouter();

  useEffect(() => {
    if (!authReady) return;
    if (!user || !isOpsRole(user.role)) {
      router.replace("/");
    }
  }, [authReady, user, router]);

  if (!authReady || !user || !isOpsRole(user.role)) {
    return (
      <div className="flex-1 flex items-center justify-center text-sm text-darklink">
        Checking access…
      </div>
    );
  }

  return (
    <div className="flex h-dvh w-full min-h-0 bg-lightgray dark:bg-dark">
      <aside
        className="hidden xl:flex w-[264px] shrink-0 border-e border-border"
        aria-label="Admin sidebar"
      >
        <div className="w-full">
          <AdminSidebar />
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <AdminHeader />
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-7xl px-4 py-6 sm:px-6 lg:px-8">{children}</div>
        </div>
      </div>
    </div>
  );
}
