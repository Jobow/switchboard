import { describe, expect, it } from "vitest";
import type { AccountUser } from "./api";
import {
  filterDirectoryUsers,
  isLastActiveAdmin,
} from "./adminUsers";

const users: AccountUser[] = [
  {
    id: "1",
    username: "boss",
    role: "admin",
    is_active: true,
  },
  {
    id: "2",
    username: "ops",
    role: "operator",
    is_active: true,
  },
  {
    id: "3",
    username: "Ada",
    role: "user",
    is_active: false,
  },
];

describe("filterDirectoryUsers", () => {
  it("matches username case-insensitively", () => {
    const rows = filterDirectoryUsers(users, {
      query: "ada",
      role: "all",
      status: "all",
    });
    expect(rows.map((row) => row.id)).toEqual(["3"]);
  });

  it("filters by role and active status together", () => {
    const rows = filterDirectoryUsers(users, {
      query: "",
      role: "operator",
      status: "active",
    });
    expect(rows.map((row) => row.username)).toEqual(["ops"]);
  });
});

describe("isLastActiveAdmin", () => {
  it("flags the only remaining active admin", () => {
    expect(isLastActiveAdmin(users, users[0])).toBe(true);
    expect(isLastActiveAdmin(users, users[1])).toBe(false);
  });

  it("allows demotion when another admin is still active", () => {
    const extra: AccountUser[] = [
      ...users,
      { id: "4", username: "root2", role: "admin", is_active: true },
    ];
    expect(isLastActiveAdmin(extra, extra[0])).toBe(false);
  });
});
