import { describe, expect, it } from "vitest";
import {
  ADMIN_AUDIT_COLUMNS,
  ADMIN_OVERVIEW_BLOCKS,
  ADMIN_USAGE_ACCOUNT_COLUMNS,
  ADMIN_USAGE_BANDS,
  ADMIN_USER_DIRECTORY_COLUMNS,
} from "./adminLayout";

describe("adminLayout", () => {
  it("orders overview as status, then activity beside config", () => {
    expect([...ADMIN_OVERVIEW_BLOCKS]).toEqual(["status", "activity", "config"]);
  });

  it("puts the account table above routing analysis on admin usage", () => {
    expect([...ADMIN_USAGE_BANDS]).toEqual([
      "traffic",
      "accounts",
      "routing-cost",
      "analysis",
    ]);
  });

  it("keeps audit and user tables to the columns that fit the page", () => {
    expect([...ADMIN_AUDIT_COLUMNS]).toEqual([
      "Time",
      "User",
      "Event",
      "Route",
      "Score",
      "Result",
      "Latency",
    ]);
    expect([...ADMIN_USER_DIRECTORY_COLUMNS]).toEqual([
      "Username",
      "Role",
      "Status",
      "Last login",
      "Sessions",
      "Actions",
    ]);
  });

  it("keeps the usage account table to the columns that fit the page", () => {
    expect([...ADMIN_USAGE_ACCOUNT_COLUMNS]).toEqual([
      "Account",
      "Requests",
      "Errors",
      "Local",
      "Cloud",
      "Tokens",
      "p50",
      "Action",
    ]);
  });
});
