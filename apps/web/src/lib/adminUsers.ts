import type { AccountUser } from "./api";

export type DirectoryRoleFilter = "all" | "admin" | "operator" | "user";
export type DirectoryStatusFilter = "all" | "active" | "disabled";

export function filterDirectoryUsers(
  users: AccountUser[],
  filters: {
    query: string;
    role: DirectoryRoleFilter;
    status: DirectoryStatusFilter;
  },
): AccountUser[] {
  const query = filters.query.trim().toLowerCase();
  return users.filter((row) => {
    if (query && !row.username.toLowerCase().includes(query)) {
      return false;
    }
    if (filters.role !== "all" && (row.role || "user") !== filters.role) {
      return false;
    }
    const active = row.is_active !== false;
    if (filters.status === "active" && !active) return false;
    if (filters.status === "disabled" && active) return false;
    return true;
  });
}

export function isLastActiveAdmin(
  users: AccountUser[],
  row: AccountUser,
): boolean {
  if (row.role !== "admin" || row.is_active === false) {
    return false;
  }
  const activeAdmins = users.filter(
    (item) => item.role === "admin" && item.is_active !== false,
  );
  return activeAdmins.length <= 1;
}

export function formatWhen(value?: string | null): string {
  if (!value) return "—";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}
