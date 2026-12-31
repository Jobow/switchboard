import { describe, expect, it } from "vitest";
import { ADMIN_NAV_ITEMS, isAdminNavActive } from "./adminNav";

describe("ADMIN_NAV_ITEMS", () => {
  it("includes Audit and Usage among the admin destinations", () => {
    const names = ADMIN_NAV_ITEMS.map((item) => item.name);
    expect(names).toEqual(
      expect.arrayContaining(["Overview", "Users", "Routing", "Host", "Usage", "Audit"]),
    );
  });

  it("marks nested admin paths as active", () => {
    const usage = ADMIN_NAV_ITEMS.find((item) => item.href === "/admin/usage");
    expect(usage).toBeTruthy();
    expect(isAdminNavActive("/admin/usage", usage!)).toBe(true);
    expect(isAdminNavActive("/usage", usage!)).toBe(false);
  });

  it("lists only admin destinations", () => {
    const hrefs = ADMIN_NAV_ITEMS.map((item) => item.href);
    expect(hrefs).toEqual([
      "/admin",
      "/admin/users",
      "/admin/routing",
      "/admin/host",
      "/admin/usage",
      "/admin/audit",
    ]);
    expect(hrefs).not.toContain("/profile");
    expect(hrefs).not.toContain("/");
  });
});
