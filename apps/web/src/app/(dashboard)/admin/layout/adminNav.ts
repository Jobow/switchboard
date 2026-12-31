export type AdminNavItem = {
  name: string;
  href: string;
  match: "exact" | "prefix";
};

export const ADMIN_NAV_ITEMS: AdminNavItem[] = [
  {
    name: "Overview",
    href: "/admin",
    match: "exact",
  },
  {
    name: "Users",
    href: "/admin/users",
    match: "prefix",
  },
  {
    name: "Routing",
    href: "/admin/routing",
    match: "prefix",
  },
  {
    name: "Host",
    href: "/admin/host",
    match: "prefix",
  },
  {
    name: "Usage",
    href: "/admin/usage",
    match: "prefix",
  },
  {
    name: "Audit",
    href: "/admin/audit",
    match: "prefix",
  },
];

export function adminSectionItems(): AdminNavItem[] {
  return ADMIN_NAV_ITEMS;
}

export function isAdminNavActive(pathname: string, item: AdminNavItem): boolean {
  if (item.match === "exact") {
    return pathname === item.href;
  }
  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
