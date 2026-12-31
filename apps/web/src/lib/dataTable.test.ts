import { describe, expect, it } from "vitest";
import {
  compareSortValues,
  DATA_TABLE_PAGE_SIZE,
  matchesQuery,
  nextSortState,
  pageCount,
  paginateRows,
  sortRows,
} from "./dataTable";

describe("nextSortState", () => {
  it("starts unsorted columns at ascending", () => {
    expect(nextSortState(null, "username")).toEqual({
      id: "username",
      direction: "asc",
    });
  });

  it("cycles the same column from ascending to descending to unsorted", () => {
    expect(nextSortState({ id: "username", direction: "asc" }, "username")).toEqual({
      id: "username",
      direction: "desc",
    });
    expect(nextSortState({ id: "username", direction: "desc" }, "username")).toBeNull();
  });

  it("starts a different column at ascending", () => {
    expect(nextSortState({ id: "username", direction: "desc" }, "role")).toEqual({
      id: "role",
      direction: "asc",
    });
  });
});

describe("compareSortValues", () => {
  it("compares strings case-insensitively", () => {
    expect(compareSortValues("Ada", "bob")).toBeLessThan(0);
    expect(compareSortValues("bob", "Ada")).toBeGreaterThan(0);
    expect(compareSortValues("Ada", "ada")).toBe(0);
  });

  it("compares numbers numerically", () => {
    expect(compareSortValues(2, 10)).toBeLessThan(0);
    expect(compareSortValues(10, 2)).toBeGreaterThan(0);
  });

  it("places null and undefined after real values", () => {
    expect(compareSortValues(null, "a")).toBeGreaterThan(0);
    expect(compareSortValues("a", null)).toBeLessThan(0);
    expect(compareSortValues(undefined, 1)).toBeGreaterThan(0);
    expect(compareSortValues(null, undefined)).toBe(0);
  });
});

describe("sortRows", () => {
  const rows = [
    { id: "1", name: "zeta", count: 2 },
    { id: "2", name: "Ada", count: 10 },
    { id: "3", name: "ada", count: 10 },
    { id: "4", name: "missing", count: null as number | null },
  ];

  it("keeps original order when sort is unset", () => {
    expect(sortRows(rows, null, (row) => row.name).map((row) => row.id)).toEqual([
      "1",
      "2",
      "3",
      "4",
    ]);
  });

  it("sorts strings ascending and keeps ties stable", () => {
    expect(
      sortRows(rows, { id: "name", direction: "asc" }, (row) => row.name).map(
        (row) => row.id,
      ),
    ).toEqual(["2", "3", "4", "1"]);
  });

  it("sorts numbers descending and keeps nulls last", () => {
    expect(
      sortRows(rows, { id: "count", direction: "desc" }, (row) => row.count).map(
        (row) => row.id,
      ),
    ).toEqual(["2", "3", "1", "4"]);
  });
});

describe("matchesQuery", () => {
  it("matches any field case-insensitively", () => {
    expect(matchesQuery("ADA", ["isabai", "Ada Lovelace"])).toBe(true);
    expect(matchesQuery("route_stream", ["route", "route_stream", "ok"])).toBe(true);
  });

  it("matches every row when the query is empty", () => {
    expect(matchesQuery("  ", ["anything"])).toBe(true);
  });

  it("rejects rows that contain none of the query text", () => {
    expect(matchesQuery("cloud", ["local", "ok"])).toBe(false);
  });
});

describe("paginateRows", () => {
  const rows = Array.from({ length: 30 }, (_, index) => index + 1);

  it("returns the first page of 25 rows", () => {
    expect(DATA_TABLE_PAGE_SIZE).toBe(25);
    expect(paginateRows(rows, 0)).toEqual(rows.slice(0, 25));
  });

  it("returns the remaining rows on the last page", () => {
    expect(paginateRows(rows, 1)).toEqual(rows.slice(25));
  });

  it("counts pages from the filtered row total", () => {
    expect(pageCount(17)).toBe(1);
    expect(pageCount(25)).toBe(1);
    expect(pageCount(26)).toBe(2);
    expect(pageCount(0)).toBe(1);
  });
});
