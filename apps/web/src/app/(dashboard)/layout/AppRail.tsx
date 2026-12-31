"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import { useApp } from "@/context/AppContext";
import { isOpsRole, routeLabel } from "@/lib/api";
import { localRuntimeUp } from "@/lib/routeChoice";
import { cn } from "@/lib/utils";
import ColorThemePicker from "@/components/shared/ColorThemePicker";
import BrandMark from "@/components/shared/BrandMark";

type RailItemProps = {
  href?: string;
  label: string;
  icon: string;
  active?: boolean;
  onClick?: () => void;
  tone?: "default" | "brand";
  tooltip?: string;
  ariaLabel?: string;
  hasPopup?: "dialog";
};

function RailItem({
  href,
  label,
  icon,
  active,
  onClick,
  tone = "default",
  tooltip,
  ariaLabel,
  hasPopup,
}: RailItemProps) {
  const className = cn(
    "group relative flex flex-col items-center justify-center gap-0.5 w-14 h-12 rounded-2xl transition-all duration-200",
    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40",
    active
      ? "bg-white/15 text-white shadow-[inset_0_0_0_1px_rgba(255,255,255,0.12)]"
      : "text-white/65 hover:text-white hover:bg-white/10",
    tone === "brand" && "bg-white/10 text-white",
  );

  const body = (
    <>
      <span className="material-symbols-outlined text-[22px]" aria-hidden>
        {icon}
      </span>
      <span className="font-label text-[10px] tracking-wide uppercase opacity-90">
        {label}
      </span>
      <span className="pointer-events-none absolute left-full ml-3 px-2 py-1 rounded-md bg-brand-navy text-on-brand-navy font-label text-label-sm opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-150 whitespace-nowrap z-50 shadow-lg border border-white/10">
        {tooltip || label}
      </span>
    </>
  );

  if (href) {
    return (
      <Link href={href} aria-label={ariaLabel || label} aria-current={active ? "page" : undefined} className={className}>
        {body}
      </Link>
    );
  }

  return (
    <button
      type="button"
      aria-label={ariaLabel || label}
      aria-haspopup={hasPopup}
      aria-expanded={hasPopup ? Boolean(active) : undefined}
      onClick={onClick}
      className={className}
    >
      {body}
    </button>
  );
}

export default function AppRail() {
  const pathname = usePathname();
  const { theme, setTheme } = useTheme();
  const {
    statusLabel,
    user,
    status,
    routing,
    routingOpen,
    setRoutingOpen,
    setParamsPanelOpen,
  } = useApp();

  const onChat = pathname === "/";
  const onUsage = pathname.startsWith("/usage");
  const onProfile = pathname.startsWith("/profile");
  const showAdmin = isOpsRole(user?.role);
  const healthBad =
    statusLabel === "unreachable" ||
    statusLabel === "down" ||
    statusLabel === "signed out";

  function openRouting() {
    setParamsPanelOpen(false);
    setRoutingOpen(true);
  }

  return (
    <aside
      aria-label="Primary"
      className="sb-rail relative z-30 flex flex-col items-center justify-between shrink-0 w-[4.5rem] py-4 bg-brand-navy text-on-brand-navy"
    >
      <div className="flex flex-col items-center gap-3">
        <Link
          href="/"
          aria-label="Switchboard home"
          className="flex flex-col items-center gap-1.5 mb-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
        >
          <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15 text-white ring-1 ring-white/20">
            <BrandMark tone="on-brand" decorative className="h-7 w-7" />
          </span>
          <span
            className={cn(
              "w-1.5 h-1.5 rounded-full",
              healthBad ? "bg-warning" : "bg-success",
            )}
            title={statusLabel}
            aria-hidden
          />
        </Link>

        <nav className="flex flex-col items-center gap-1.5" aria-label="Workspace">
          <RailItem href="/" label="Chat" icon="chat_bubble" active={onChat} />
          <RailItem
            href="/usage"
            label="Usage"
            icon="monitoring"
            active={onUsage}
          />
          <RailItem
            label="Route"
            icon="alt_route"
            active={routingOpen}
            tooltip={`Route · ${routeLabel(routing.route)}`}
            ariaLabel={`Change routing, currently ${routeLabel(routing.route)}`}
            hasPopup="dialog"
            onClick={openRouting}
          />
          {showAdmin ? (
            <RailItem
              href="/admin"
              label="Admin"
              icon="admin_panel_settings"
              active={pathname.startsWith("/admin")}
            />
          ) : null}
          <RailItem
            href="/profile"
            label="Profile"
            icon="person"
            active={onProfile}
          />
        </nav>
      </div>

      <div className="flex flex-col items-center gap-2">
        <div
          className="flex flex-col items-center gap-1 rounded-2xl bg-white/8 p-1"
          role="group"
          aria-label="Appearance"
        >
          <ColorThemePicker variant="rail" side="right" align="end" />
          <RailItem
            label={theme === "dark" ? "Light" : "Dark"}
            icon={theme === "dark" ? "light_mode" : "dark_mode"}
            onClick={() =>
              setTheme((prev) => (prev === "light" ? "dark" : "light"))
            }
          />
        </div>
        <Link
          href="/profile"
          aria-label={`Profile: ${user?.username || "Account"}`}
          title={user?.username || "Profile"}
          className="mt-0.5 flex flex-col items-center gap-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 rounded-2xl"
        >
          <span
            className={cn(
              "inline-flex h-10 w-10 items-center justify-center rounded-2xl bg-white/15 font-label text-label-md ring-1 ring-white/15",
              onProfile && "ring-2 ring-white/50",
            )}
          >
            {(user?.username || "?").slice(0, 1).toUpperCase()}
          </span>
          <span className="font-label text-[10px] uppercase tracking-wide text-white/60 max-w-[3.5rem] truncate">
            {user?.username}
          </span>
        </Link>
        <p className="sr-only">
          Status {statusLabel}. Local {localRuntimeUp(status) ? "up" : "down"}. Cloud{" "}
          {status?.cloud.up ? "up" : "down"}.
        </p>
      </div>
    </aside>
  );
}
