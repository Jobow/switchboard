export type AdminNavItem = {
  name: string;
  href: string;
  icon: string;
  match: "exact" | "prefix";
};

export type AdminNavSection = {
  heading: string;
  items: AdminNavItem[];
};

export const ADMIN_NAV: AdminNavSection[] = [
  {
    heading: "Admin",
    items: [
      {
        name: "Overview",
        href: "/admin",
        icon: "solar:widget-2-linear",
        match: "exact",
      },
      {
        name: "Users",
        href: "/admin/users",
        icon: "solar:users-group-rounded-linear",
        match: "prefix",
      },
      {
        name: "Routing",
        href: "/admin/routing",
        icon: "solar:map-arrow-right-linear",
        match: "prefix",
      },
      {
        name: "Host",
        href: "/admin/host",
        icon: "solar:server-linear",
        match: "prefix",
      },
    ],
  },
  {
    heading: "Workspace",
    items: [
      {
        name: "Back to Chat",
        href: "/",
        icon: "solar:chat-round-line-linear",
        match: "exact",
      },
      {
        name: "Usage",
        href: "/usage",
        icon: "solar:chart-line-duotone",
        match: "prefix",
      },
    ],
  },
];

export function isAdminNavActive(pathname: string, item: AdminNavItem): boolean {
  if (item.match === "exact") {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
