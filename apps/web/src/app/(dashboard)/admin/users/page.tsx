"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import { Icon } from "@iconify/react";
import BreadcrumbComp from "@/app/(dashboard)/layout/shared/breadcrumb/BreadcrumbComp";
import CardBox from "@/components/shared/CardBox";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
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
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<UserRole>("user");
  const [busy, setBusy] = useState(false);
  const canMutate = isAdminRole(me?.role);

  const load = useCallback(async () => {
    const res = await apiFetch("/admin/users", token);
    if (!res.ok) return;
    const body = await res.json();
    setUsers((body.data || []) as AccountUser[]);
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  async function onCreate(event: FormEvent) {
    event.preventDefault();
    if (!canMutate) return;
    setBusy(true);
    const res = await apiFetch("/admin/users", token, {
      method: "POST",
      body: JSON.stringify({ username, password, role }),
    });
    setBusy(false);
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
  }

  async function patchUser(
    id: string,
    patch: { role?: string; is_active?: boolean; password?: string },
  ) {
    if (!canMutate) return;
    const res = await apiFetch(`/admin/users/${id}`, token, {
      method: "PATCH",
      body: JSON.stringify(patch),
    });
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      showToast(typeof body.detail === "string" ? body.detail : "Update failed");
      return;
    }
    showToast("User updated");
    await load();
  }

  function roleBadge(roleValue: string | undefined) {
    const value = roleValue || "user";
    if (value === "admin") return <Badge variant="lightPrimary">{value}</Badge>;
    if (value === "operator") return <Badge variant="lightInfo">{value}</Badge>;
    return <Badge variant="lightSecondary">{value}</Badge>;
  }

  return (
    <>
      <BreadcrumbComp title="Users" items={BCrumb} />

      <div className="grid gap-6">
        {canMutate ? (
          <CardBox>
            <h5 className="card-title">Create user</h5>
            <p className="text-sm text-darklink mt-1 mb-6">
              Public signup is disabled. Admins create accounts and assign roles.
            </p>
            <form onSubmit={onCreate} className="flex flex-col gap-6">
              <div className="grid gap-6 md:grid-cols-3">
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
                    <SelectTrigger className="mt-2 w-full">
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
                <Button type="submit" disabled={busy}>
                  <Icon icon="solar:user-plus-outline" height={18} />
                  Create
                </Button>
              </div>
            </form>
          </CardBox>
        ) : (
          <CardBox>
            <p className="text-sm text-darklink">
              Operators can view users; only admins can create or change roles.
            </p>
          </CardBox>
        )}

        <div className="rounded-3xl dark:shadow-dark-md shadow-md bg-background p-6 relative w-full break-words">
          <h5 className="card-title">Directory</h5>
          <div className="mt-3">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="ps-6">Username</TableHead>
                  <TableHead>Role</TableHead>
                  <TableHead>Status</TableHead>
                  {canMutate ? <TableHead className="text-right pe-6">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {users.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="ps-6 font-medium">{row.username}</TableCell>
                    <TableCell>
                      {canMutate ? (
                        <Select
                          value={row.role || "user"}
                          onValueChange={(value) =>
                            void patchUser(row.id, { role: value })
                          }
                        >
                          <SelectTrigger className="w-[140px]">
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
                    {canMutate ? (
                      <TableCell className="text-right pe-6">
                        <Button
                          type="button"
                          variant="ghostprimary"
                          size="sm"
                          onClick={() =>
                            void patchUser(row.id, {
                              is_active: row.is_active === false,
                            })
                          }
                        >
                          {row.is_active === false ? "Activate" : "Disable"}
                        </Button>
                      </TableCell>
                    ) : null}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </div>
      </div>
    </>
  );
}
