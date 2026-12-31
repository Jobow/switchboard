"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import AdminPageHeader from "../layout/AdminPageHeader";
import CardBox from "@/components/shared/CardBox";
import ConfirmDialog from "@/components/shared/ConfirmDialog";
import DataTable, { type DataTableColumn } from "@/components/shared/DataTable";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { apiFetch, isAdminRole, type AccountUser, type UserRole } from "@/lib/api";
import {
  filterDirectoryUsers,
  formatWhen,
  isLastActiveAdmin,
  type DirectoryRoleFilter,
  type DirectoryStatusFilter,
} from "@/lib/adminUsers";
import { adminErrorMessage } from "@/lib/adminErrors";
import { ADMIN_USER_DIRECTORY_COLUMNS } from "@/lib/adminLayout";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

export default function AdminUsersPage() {
  const { user: me, token } = useApp();
  const { showToast } = useToast();
  const [users, setUsers] = useState<AccountUser[]>([]);
  const [sessionCounts, setSessionCounts] = useState<Record<string, number>>({});
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("user");
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState<DirectoryRoleFilter>("all");
  const [statusFilter, setStatusFilter] = useState<DirectoryStatusFilter>("all");
  const [busy, setBusy] = useState(false);
  const [resetTarget, setResetTarget] = useState<AccountUser | null>(null);
  const [resetPassword, setResetPassword] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [confirm, setConfirm] = useState<{
    kind: "user-disable" | "user-revoke";
    user: AccountUser;
  } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const canMutate = isAdminRole(me?.role);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await apiFetch("/admin/users", token, { signal });
      if (signal?.aborted) return;
      if (!res.ok) {
        setLoadError(await adminErrorMessage(res, "Could not load users."));
        setLoaded(true);
        return;
      }
      const body = await res.json();
      if (signal?.aborted) return;
      const rows = (body.data || []) as AccountUser[];
      setUsers(rows);
      setSessionCounts(
        Object.fromEntries(rows.map((row) => [row.id, Number(row.session_count || 0)])),
      );
      setLoadError(null);
      setLoaded(true);
    } catch {
      if (signal?.aborted) return;
      setLoadError("Could not load users.");
      setLoaded(true);
    }
  }, [token]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const visible = useMemo(
    () =>
      filterDirectoryUsers(users, {
        query,
        role: roleFilter,
        status: statusFilter,
      }),
    [users, query, roleFilter, statusFilter],
  );

  const hasFilters =
    query.trim().length > 0 || roleFilter !== "all" || statusFilter !== "all";

  const columns = useMemo<DataTableColumn<AccountUser>[]>(
    () => [
      {
        id: "username",
        header: ADMIN_USER_DIRECTORY_COLUMNS[0],
        sortValue: (row) => row.username,
        cell: (row) => (
          <span className="font-medium text-dark dark:text-white">{row.username}</span>
        ),
      },
      {
        id: "role",
        header: ADMIN_USER_DIRECTORY_COLUMNS[1],
        sortValue: (row) => row.role || "user",
        cell: (row) => {
          const lastAdmin = isLastActiveAdmin(users, row);
          if (!canMutate) return roleBadge(row.role);
          return (
            <Select
              value={row.role || "user"}
              disabled={lastAdmin}
              onValueChange={(value) => void patchUser(row.id, { role: value })}
            >
              <SelectTrigger className="w-[106px] h-8 rounded-lg text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="user">user</SelectItem>
                <SelectItem value="operator">operator</SelectItem>
                <SelectItem value="admin">admin</SelectItem>
              </SelectContent>
            </Select>
          );
        },
      },
      {
        id: "status",
        header: ADMIN_USER_DIRECTORY_COLUMNS[2],
        sortValue: (row) => (row.is_active === false ? "Disabled" : "Active"),
        cell: (row) =>
          row.is_active === false ? (
            <Badge variant="lightError">Disabled</Badge>
          ) : (
            <Badge variant="lightSuccess">Active</Badge>
          ),
      },
      {
        id: "lastLogin",
        header: ADMIN_USER_DIRECTORY_COLUMNS[3],
        sortValue: (row) => row.last_login_at,
        cell: (row) => (
          <span className="text-xs text-darklink tabular-nums">
            {formatWhen(row.last_login_at)}
          </span>
        ),
      },
      {
        id: "sessions",
        header: ADMIN_USER_DIRECTORY_COLUMNS[4],
        align: "end",
        sortValue: (row) => sessionCounts[row.id] ?? 0,
        cell: (row) => sessionCounts[row.id] ?? 0,
      },
      {
        id: "actions",
        header: ADMIN_USER_DIRECTORY_COLUMNS[5],
        sortable: false,
        align: "end",
        cell: (row) => {
          const lastAdmin = isLastActiveAdmin(users, row);
          return (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghostprimary"
                  size="sm"
                  className="px-2 h-8 rounded-lg text-xs"
                  aria-label={`Actions for ${row.username}`}
                >
                  Actions
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild>
                  <Link href={`/admin/usage?user=${encodeURIComponent(row.id)}`}>
                    Usage
                  </Link>
                </DropdownMenuItem>
                {canMutate ? (
                  <>
                    <DropdownMenuItem
                      onSelect={() => {
                        setResetTarget(row);
                        setResetPassword("");
                      }}
                    >
                      Reset password
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() =>
                        setConfirm({ kind: "user-revoke", user: row })
                      }
                    >
                      Revoke sessions
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={lastAdmin && row.is_active !== false}
                      onSelect={() => {
                        if (row.is_active === false) {
                          void patchUser(row.id, { is_active: true });
                          return;
                        }
                        setConfirm({ kind: "user-disable", user: row });
                      }}
                    >
                      {row.is_active === false ? "Activate" : "Disable"}
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          );
        },
      },
    ],
    [canMutate, load, sessionCounts, token, users],
  );

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!canMutate) return;
    setBusy(true);
    try {
      const res = await apiFetch("/admin/users", token, {
        method: "POST",
        body: JSON.stringify({ username, password, role }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        showToast(typeof body.detail === "string" ? body.detail : "Could not create user");
        return;
      }
      setUsername("");
      setPassword("");
      setRole("user");
      setCreateOpen(false);
      showToast("User created");
      await load();
    } catch {
      showToast("Could not create user");
    } finally {
      setBusy(false);
    }
  }

  async function patchUser(
    id: string,
    patch: { role?: string; is_active?: boolean; password?: string },
  ) {
    if (!canMutate) return false;
    try {
      const res = await apiFetch(`/admin/users/${id}`, token, {
        method: "PATCH",
        body: JSON.stringify(patch),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        showToast(typeof body.detail === "string" ? body.detail : "Update failed");
        return false;
      }
      showToast("User updated");
      await load();
      return true;
    } catch {
      showToast("Update failed");
      return false;
    }
  }

  async function revokeSessions(id: string) {
    if (!canMutate) return;
    try {
      const res = await apiFetch(`/admin/users/${id}/sessions`, token, {
        method: "DELETE",
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        showToast(typeof body.detail === "string" ? body.detail : "Could not revoke sessions");
        return;
      }
      showToast("Sessions revoked");
      await load();
    } catch {
      showToast("Could not revoke sessions");
    }
  }

  async function onResetPassword(event: FormEvent) {
    event.preventDefault();
    if (!resetTarget) return;
    const ok = await patchUser(resetTarget.id, { password: resetPassword });
    if (!ok) return;
    await revokeSessions(resetTarget.id);
    setResetTarget(null);
    setResetPassword("");
  }

  function roleBadge(roleValue: string | undefined) {
    const value = roleValue || "user";
    if (value === "admin") return <Badge variant="lightPrimary">{value}</Badge>;
    if (value === "operator") return <Badge variant="lightInfo">{value}</Badge>;
    return <Badge variant="lightSecondary">{value}</Badge>;
  }

  return (
    <div className="min-w-0 flex flex-col gap-4">
      <AdminPageHeader
        title="Users"
        subtitle="Manage accounts, roles, active sessions, and password resets."
        actions={
          <>
            <Badge variant="lightInfo" className="tabular-nums">
              {users.length} {users.length === 1 ? "account" : "accounts"}
            </Badge>
            {canMutate ? (
              <Button
                type="button"
                size="sm"
                className="rounded-xl"
                onClick={() => setCreateOpen(true)}
              >
                <Icon icon="solar:user-plus-outline" height={16} />
                Create user
              </Button>
            ) : null}
          </>
        }
      />

      {!canMutate ? (
        <Alert variant="lightinfo">
          <AlertDescription>
            Operators can view users. Admins create accounts, reset passwords, revoke sessions, and change roles.
          </AlertDescription>
        </Alert>
      ) : null}

      <div className="flex flex-col gap-3 min-w-0">
        {loadError ? (
          <Alert variant="lighterror">
            <AlertDescription>{loadError}</AlertDescription>
          </Alert>
        ) : null}

        <CardBox className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
            <div className="flex items-center gap-2.5">
              <h2 className="font-title text-title-md">Directory</h2>
              <Badge variant="lightSecondary" className="tabular-nums">
                {visible.length} of {users.length}
              </Badge>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 w-full lg:w-auto">
              <Input
                aria-label="Search users"
                placeholder="Search username…"
                className="w-full sm:w-56"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <Select
                value={roleFilter}
                onValueChange={(value) => setRoleFilter(value as DirectoryRoleFilter)}
              >
                <SelectTrigger className="w-[calc(50%-0.3125rem)] sm:w-[135px] rounded-xl">
                  <SelectValue placeholder="Role" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All roles</SelectItem>
                  <SelectItem value="admin">admin</SelectItem>
                  <SelectItem value="operator">operator</SelectItem>
                  <SelectItem value="user">user</SelectItem>
                </SelectContent>
              </Select>
              <Select
                value={statusFilter}
                onValueChange={(value) =>
                  setStatusFilter(value as DirectoryStatusFilter)
                }
              >
                <SelectTrigger className="w-[calc(50%-0.3125rem)] sm:w-[140px] rounded-xl">
                  <SelectValue placeholder="Status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All statuses</SelectItem>
                  <SelectItem value="active">Active</SelectItem>
                  <SelectItem value="disabled">Disabled</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {!loaded && !loadError ? (
            <div className="flex flex-col gap-2 py-2">
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </div>
          ) : (
            <DataTable
              rows={visible}
              columns={columns}
              getRowId={(row) => row.id}
              emptyTitle="No matching accounts"
              emptyDescription={
                hasFilters
                  ? "Try clearing your search or role/status filters."
                  : "Create an account to get started."
              }
              emptyAction={
                hasFilters ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl"
                    onClick={() => {
                      setQuery("");
                      setRoleFilter("all");
                      setStatusFilter("all");
                    }}
                  >
                    Clear filters
                  </Button>
                ) : null
              }
            />
          )}
        </CardBox>
      </div>

      <Dialog
        open={Boolean(resetTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setResetTarget(null);
            setResetPassword("");
          }
        }}
      >
        <DialogContent>
          <form onSubmit={onResetPassword}>
            <DialogHeader>
              <DialogTitle>Reset password</DialogTitle>
              <DialogDescription>
                Set a new password for {resetTarget?.username}. Their sessions will
                be revoked so they must sign in again.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4">
              <Label htmlFor="reset-password">New password</Label>
              <Input
                id="reset-password"
                className="mt-2"
                type="password"
                placeholder="Min 8 characters"
                minLength={8}
                required
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
              />
            </div>
            <DialogFooter className="mt-6 gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={() => {
                  setResetTarget(null);
                  setResetPassword("");
                }}
              >
                Cancel
              </Button>
              <Button type="submit" className="rounded-xl">
                Save password
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <form onSubmit={onCreate}>
            <DialogHeader>
              <DialogTitle>Create user</DialogTitle>
              <DialogDescription>
                Public signup is disabled. Admins create accounts and assign roles.
              </DialogDescription>
            </DialogHeader>
            <div className="mt-4 grid gap-3">
              <div>
                <Label htmlFor="new-username">Username</Label>
                <Input
                  id="new-username"
                  className="mt-1.5"
                  placeholder="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  disabled={busy}
                  required
                />
              </div>
              <div>
                <Label htmlFor="new-password">Password</Label>
                <Input
                  id="new-password"
                  className="mt-1.5"
                  type="password"
                  placeholder="Min 8 characters"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={busy}
                  required
                  minLength={8}
                />
              </div>
              <div>
                <Label>Role</Label>
                <Select
                  value={role}
                  onValueChange={(value) => setRole(value as UserRole)}
                  disabled={busy}
                >
                  <SelectTrigger className="mt-1.5 w-full rounded-xl">
                    <SelectValue placeholder="Select role" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="user">user</SelectItem>
                    <SelectItem value="operator">operator</SelectItem>
                    <SelectItem value="admin">admin</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <DialogFooter className="mt-6 gap-2">
              <Button
                type="button"
                variant="outline"
                className="rounded-xl"
                onClick={() => setCreateOpen(false)}
              >
                Cancel
              </Button>
              <Button type="submit" className="rounded-xl" disabled={busy}>
                <Icon icon="solar:user-plus-outline" height={18} />
                {busy ? "Creating…" : "Create user"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={Boolean(confirm)}
        kind={confirm?.kind || "user-disable"}
        name={confirm?.user.username}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
        onConfirm={() => {
          if (!confirm) return;
          if (confirm.kind === "user-revoke") {
            void revokeSessions(confirm.user.id).then(() => setConfirm(null));
            return;
          }
          void patchUser(confirm.user.id, { is_active: false }).then(() =>
            setConfirm(null),
          );
        }}
      />
    </div>
  );
}
