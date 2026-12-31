"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useApp } from "@/context/AppContext";
import { isOpsRole } from "@/lib/api";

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
      <div className="flex-1 flex items-center justify-center text-sm text-light-on-surface-variant">
        Checking access…
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="w-full px-5 sm:px-8 pt-4 pb-8 flex flex-col gap-4">
        {children}
      </div>
    </div>
  );
}
