"use client";

import { FormEvent, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { apiFetch, isAdminRole, type AccountUser, type UserRole } from "@/lib/api";
import {
  filterDirectoryUsers,
  formatWhen,
  isLastActiveAdmin,
  type DirectoryRoleFilter,
  type DirectoryStatusFilter,
} from "@/lib/adminUsers";
import { adminErrorMessage } from "@/lib/adminErrors";
import { useApp } from "@/context/AppContext";
import { useToast } from "@/context/ToastContext";

const BCrumb = [
  { to: "/admin", title: "Admin" },
  { title: "Users" },
];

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
  const canMutate = isAdminRole(me?.role);
  const [loadError, setLoadError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await apiFetch("/admin/users", token);
    if (!res.ok) {
      setLoadError(await adminErrorMessage(res, "Could not load users."));
      return;
    }
    const body = await res.json();
    const rows = (body.data || []) as AccountUser[];
    setUsers(rows);
    setSessionCounts(
      Object.fromEntries(rows.map((row) => [row.id, Number(row.session_count || 0)])),
    );
    setLoadError(null);
  }, [token]);

  useEffect(() => {
    void load();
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
    <div className="min-w-0">
      <BreadcrumbComp
        title="Users"
        subtitle="Manage accounts, roles, active sessions, and password resets."
        items={BCrumb}
        actions={
          <Badge variant="lightInfo" className="tabular-nums">
            {users.length} {users.length === 1 ? "account" : "accounts"}
          </Badge>
        }
      />

      <div className="flex flex-col gap-6 min-w-0">
        {loadError ? (
          <p className="rounded-xl border border-error/40 bg-lighterror/40 px-4 py-3 text-sm text-error">
            {loadError}
          </p>
        ) : null}
        {canMutate ? (
          <CardBox className="border border-border/60 min-w-0">
            <h5 className="card-title">Create user</h5>
            <p className="text-sm text-darklink mt-1 mb-5">
              Public signup is disabled. Admins create accounts and assign roles.
            </p>
            <form onSubmit={onCreate} className="flex flex-col gap-5">
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <Label htmlFor="new-username">Username</Label>
                  <Input
                    id="new-username"
                    className="mt-2"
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
                    className="mt-2"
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
                    <SelectTrigger className="mt-2 w-full rounded-xl">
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
              <div>
                <Button type="submit" className="rounded-xl" disabled={busy}>
                  <Icon icon="solar:user-plus-outline" height={18} />
                  {busy ? "Creating…" : "Create user"}
                </Button>
              </div>
            </form>
          </CardBox>
        ) : (
          <CardBox className="border border-border/60">
            <div className="flex items-center gap-2.5 text-sm text-darklink">
              <Icon icon="solar:info-circle-linear" height={18} className="shrink-0" />
              <span>
                Operators can view users; only admins can create, reset passwords,
                revoke sessions, or change roles.
              </span>
            </div>
          </CardBox>
        )}

        <CardBox className="border border-border/60 min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
            <div className="flex items-center gap-2.5">
              <h5 className="card-title">Directory</h5>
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

          {visible.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border py-12 px-4 text-center">
              <p className="text-sm font-medium text-dark dark:text-white">
                No matching accounts
              </p>
              <p className="text-xs text-darklink mt-1">
                {hasFilters
                  ? "Try clearing your search or role/status filters."
                  : "Create an account above to get started."}
              </p>
              {hasFilters ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="mt-4 rounded-xl"
                  onClick={() => {
                    setQuery("");
                    setRoleFilter("all");
                    setStatusFilter("all");
                  }}
                >
                  Clear filters
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="overflow-x-auto -mx-2 px-2">
              <Table className="[&_th]:px-2 [&_td]:px-2">
                <TableHeader>
                  <TableRow>
                    <TableHead>Username</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead>Last login</TableHead>
                    <TableHead className="text-right">Sessions</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visible.map((row) => {
                    const lastAdmin = isLastActiveAdmin(users, row);
                    return (
                      <TableRow key={row.id}>
                        <TableCell className="font-medium text-dark dark:text-white">
                          {row.username}
                        </TableCell>
                        <TableCell>
                          {canMutate ? (
                            <Select
                              value={row.role || "user"}
                              disabled={lastAdmin}
                              onValueChange={(value) =>
                                void patchUser(row.id, { role: value })
                              }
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
                          ) : (
                            roleBadge(row.role)
                          )}
                        </TableCell>
                        <TableCell>
                          {row.is_active === false ? (
                            <Badge variant="lightError">Disabled</Badge>
                          ) : (
                            <Badge variant="lightSuccess">Active</Badge>
                          )}
                        </TableCell>
                        <TableCell className="text-xs text-darklink tabular-nums">
                          {formatWhen(row.created_at)}
                        </TableCell>
                        <TableCell className="text-xs text-darklink tabular-nums">
                          {formatWhen(row.last_login_at)}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {sessionCounts[row.id] ?? 0}
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="inline-flex items-center justify-end gap-0.5 whitespace-nowrap">
                            <Button
                              type="button"
                              variant="ghostprimary"
                              size="sm"
                              className="px-2 h-8 rounded-lg text-xs"
                              asChild
                            >
                              <Link href={`/admin/usage?user=${encodeURIComponent(row.id)}`}>
                                Usage
                              </Link>
                            </Button>
                            {canMutate ? (
                              <>
                                <Button
                                  type="button"
                                  variant="ghostprimary"
                                  size="sm"
                                  className="px-2 h-8 rounded-lg text-xs"
                                  onClick={() => {
                                    setResetTarget(row);
                                    setResetPassword("");
                                  }}
                                >
                                  Reset
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghostprimary"
                                  size="sm"
                                  className="px-2 h-8 rounded-lg text-xs"
                                  onClick={() => void revokeSessions(row.id)}
                                >
                                  Revoke
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className={
                                    row.is_active === false
                                      ? "px-2 h-8 rounded-lg text-xs text-success hover:bg-lightsuccess hover:text-success"
                                      : "px-2 h-8 rounded-lg text-xs text-error hover:bg-lighterror hover:text-error"
                                  }
                                  disabled={lastAdmin && row.is_active !== false}
                                  onClick={() =>
                                    void patchUser(row.id, {
                                      is_active: row.is_active === false,
                                    })
                                  }
                                >
                                  {row.is_active === false ? "Activate" : "Disable"}
                                </Button>
                              </>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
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
    </div>
  );
}
