import type { UserUsageRow } from "@/components/chat/types";

export function usageAccountRows(
  rows: readonly UserUsageRow[],
  selected: string,
): UserUsageRow[] {
  if (!selected || selected === "host") return [...rows];
  return rows.filter((row) => row.user_id === selected);
}

export function usageDrilldownReady({
  selected,
  hostLoaded,
  scopedLoaded,
}: {
  selected: string;
  hostLoaded: boolean;
  scopedLoaded: boolean;
}): boolean {
  if (!hostLoaded) return false;
  if (!selected || selected === "host") return true;
  return scopedLoaded;
}

export function usagePageCopy(
  selected: string,
  selectedName: string,
): {
  subtitle: string;
  tableHint: string;
  emptyTitle: string;
  emptyDescription: string;
} {
  if (!selected || selected === "host") {
    return {
      subtitle:
        "Host totals with a per-account breakdown. Currently viewing All accounts.",
      tableHint: "Select an account to filter the numbers on this page.",
      emptyTitle: "No account usage recorded yet",
      emptyDescription:
        "Usage rows appear once accounts send requests through Switchboard.",
    };
  }
  return {
    subtitle: `Usage recorded for ${selectedName}.`,
    tableHint: "Showing usage for this account only.",
    emptyTitle: `No usage recorded for ${selectedName}`,
    emptyDescription:
      "This account has not sent requests through Switchboard yet.",
  };
}
