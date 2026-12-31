export type SortDirection = "asc" | "desc";

export type SortState = {
  id: string;
  direction: SortDirection;
};

export type SortValue = string | number | boolean | null | undefined;

export const DATA_TABLE_PAGE_SIZE = 25;

export function nextSortState(
  current: SortState | null,
  columnId: string,
): SortState | null {
  if (!current || current.id !== columnId) {
    return { id: columnId, direction: "asc" };
  }
  if (current.direction === "asc") {
    return { id: columnId, direction: "desc" };
  }
  return null;
}

function isMissing(value: SortValue): boolean {
  return value === null || value === undefined;
}

export function compareSortValues(a: SortValue, b: SortValue): number {
  const aMissing = isMissing(a);
  const bMissing = isMissing(b);
  if (aMissing && bMissing) return 0;
  if (aMissing) return 1;
  if (bMissing) return -1;

  if (typeof a === "number" && typeof b === "number") {
    return a - b;
  }

  const left = String(a).toLocaleLowerCase();
  const right = String(b).toLocaleLowerCase();
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function sortRows<T>(
  rows: readonly T[],
  sort: SortState | null,
  valueOf: (row: T) => SortValue,
): T[] {
  if (!sort) return [...rows];
  const decorated = rows.map((row, index) => ({ row, index }));
  decorated.sort((left, right) => {
    const leftValue = valueOf(left.row);
    const rightValue = valueOf(right.row);
    const leftMissing = isMissing(leftValue);
    const rightMissing = isMissing(rightValue);
    if (leftMissing && rightMissing) return left.index - right.index;
    if (leftMissing) return 1;
    if (rightMissing) return -1;
    const compared = compareSortValues(leftValue, rightValue);
    if (compared !== 0) {
      return sort.direction === "asc" ? compared : -compared;
    }
    return left.index - right.index;
  });
  return decorated.map((item) => item.row);
}

export function matchesQuery(
  query: string,
  fields: readonly (string | number | boolean | null | undefined)[],
): boolean {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return true;
  return fields.some((field) => {
    if (field === null || field === undefined) return false;
    return String(field).toLocaleLowerCase().includes(needle);
  });
}

export function paginateRows<T>(
  rows: readonly T[],
  pageIndex: number,
  pageSize: number = DATA_TABLE_PAGE_SIZE,
): T[] {
  const safePage = Math.max(0, pageIndex);
  const start = safePage * pageSize;
  return rows.slice(start, start + pageSize);
}

export function pageCount(
  rowCount: number,
  pageSize: number = DATA_TABLE_PAGE_SIZE,
): number {
  if (rowCount <= 0) return 1;
  return Math.ceil(rowCount / pageSize);
}
