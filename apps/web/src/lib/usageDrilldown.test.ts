import { describe, expect, it } from "vitest";
import type { UserUsageRow } from "@/components/chat/types";
import {
  usageAccountRows,
  usageDrilldownReady,
  usagePageCopy,
} from "./usageDrilldown";

const rows: UserUsageRow[] = [
  {
    user_id: "u-isabai",
    username: "isabai",
    requests: 35,
    successes: 35,
    errors: 0,
    error_rate: 0,
    local: 32,
    cloud: 3,
    prompt_tokens: 10,
    completion_tokens: 5,
    latency_p50_ms: 20,
  },
  {
    user_id: "u-api",
    username: "api",
    requests: 12,
    successes: 12,
    errors: 0,
    error_rate: 0,
    local: 12,
    cloud: 0,
    prompt_tokens: 4,
    completion_tokens: 2,
    latency_p50_ms: 10,
  },
];

describe("usageAccountRows", () => {
  it("keeps every account on the host view", () => {
    expect(usageAccountRows(rows, "host").map((row) => row.user_id)).toEqual([
      "u-isabai",
      "u-api",
    ]);
  });

  it("keeps only the drilled-down account", () => {
    expect(usageAccountRows(rows, "u-isabai").map((row) => row.username)).toEqual([
      "isabai",
    ]);
  });

  it("returns no rows when the drilled-down account has no usage", () => {
    expect(usageAccountRows(rows, "u-gapcheck")).toEqual([]);
  });
});

describe("usageDrilldownReady", () => {
  it("waits for host metrics on the all-accounts view", () => {
    expect(
      usageDrilldownReady({ selected: "host", hostLoaded: false, scopedLoaded: false }),
    ).toBe(false);
    expect(
      usageDrilldownReady({ selected: "host", hostLoaded: true, scopedLoaded: false }),
    ).toBe(true);
  });

  it("waits for scoped metrics when a user query is present", () => {
    expect(
      usageDrilldownReady({
        selected: "u-isabai",
        hostLoaded: true,
        scopedLoaded: false,
      }),
    ).toBe(false);
    expect(
      usageDrilldownReady({
        selected: "u-isabai",
        hostLoaded: true,
        scopedLoaded: true,
      }),
    ).toBe(true);
  });
});

describe("usagePageCopy", () => {
  it("describes host totals on the all-accounts view", () => {
    expect(usagePageCopy("host", "All accounts")).toEqual({
      subtitle: "Host totals with a per-account breakdown. Currently viewing All accounts.",
      tableHint: "Select an account to filter the numbers on this page.",
      emptyTitle: "No account usage recorded yet",
      emptyDescription:
        "Usage rows appear once accounts send requests through Switchboard.",
    });
  });

  it("describes a single account drill-down", () => {
    expect(usagePageCopy("u-gapcheck", "gapcheck_admin")).toEqual({
      subtitle: "Usage recorded for gapcheck_admin.",
      tableHint: "Showing usage for this account only.",
      emptyTitle: "No usage recorded for gapcheck_admin",
      emptyDescription:
        "This account has not sent requests through Switchboard yet.",
    });
  });
});
