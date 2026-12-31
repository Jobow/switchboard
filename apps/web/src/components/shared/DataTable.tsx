"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  createPaginatedRowModel,
  rowPaginationFeature,
  rowSortingFeature,
  tableFeatures,
  useTable,
  type ColumnDef,
  type RowData,
} from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import DataTableColumnHeader from "@/components/shared/DataTableColumnHeader";
import {
  DATA_TABLE_PAGE_SIZE,
  nextSortState,
  pageCount,
  sortRows,
  type SortState,
  type SortValue,
} from "@/lib/dataTable";
import { cn } from "@/lib/utils";

const features = tableFeatures({
  rowSortingFeature,
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
});

export type DataTableColumn<T extends RowData> = {
  id: string;
  header: string;
  sortable?: boolean;
  align?: "start" | "end";
  sortValue?: (row: T) => SortValue;
  cell: (row: T) => ReactNode;
};

type DataTableProps<T extends RowData> = {
  rows: T[];
  columns: DataTableColumn<T>[];
  getRowId: (row: T, index: number) => string;
  initialSort?: SortState | null;
  toolbar?: ReactNode;
  countLabel?: string;
  emptyTitle: string;
  emptyDescription?: string;
  emptyAction?: ReactNode;
  onRowClick?: (row: T) => void;
  getRowClassName?: (row: T) => string | undefined;
  className?: string;
};

function ariaSort(
  sortable: boolean,
  sort: SortState | null,
  columnId: string,
): "none" | "ascending" | "descending" | undefined {
  if (!sortable) return undefined;
  if (!sort || sort.id !== columnId) return "none";
  return sort.direction === "asc" ? "ascending" : "descending";
}

export default function DataTable<T extends RowData>({
  rows,
  columns,
  getRowId,
  initialSort = null,
  toolbar,
  countLabel,
  emptyTitle,
  emptyDescription,
  emptyAction,
  onRowClick,
  getRowClassName,
  className,
}: DataTableProps<T>) {
  const [sort, setSort] = useState<SortState | null>(initialSort);

  const sortedRows = useMemo(() => {
    const column = columns.find((item) => item.id === sort?.id);
    if (!sort || !column?.sortValue) return rows;
    return sortRows(rows, sort, column.sortValue);
  }, [columns, rows, sort]);

  const tanstackColumns = useMemo<ColumnDef<typeof features, T>[]>(
    () =>
      columns.map((column) => ({
        id: column.id,
        header: column.header,
        enableSorting: Boolean(column.sortable !== false && column.sortValue),
        accessorFn: (row: T) => column.sortValue?.(row) ?? null,
        cell: ({ row }) => column.cell(row.original),
      })),
    [columns],
  );

  const table = useTable({
    features,
    columns: tanstackColumns,
    data: sortedRows,
    manualSorting: true,
    autoResetPageIndex: true,
    initialState: {
      pagination: { pageIndex: 0, pageSize: DATA_TABLE_PAGE_SIZE },
    },
    getRowId,
  });

  const pageRows = table.getRowModel().rows;
  const filteredCount = sortedRows.length;
  const totalPages = pageCount(filteredCount);
  const pageIndex = table.state.pagination.pageIndex;
  const showPagination = filteredCount > DATA_TABLE_PAGE_SIZE;
  const rangeStart = filteredCount === 0 ? 0 : pageIndex * DATA_TABLE_PAGE_SIZE + 1;
  const rangeEnd = Math.min(filteredCount, (pageIndex + 1) * DATA_TABLE_PAGE_SIZE);

  return (
    <div className={cn("flex flex-col gap-3 min-w-0", className)}>
      {toolbar || countLabel ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          {toolbar ? <div className="min-w-0 flex-1">{toolbar}</div> : null}
          {countLabel ? (
            <p className="text-xs tabular-nums text-darklink">{countLabel}</p>
          ) : null}
        </div>
      ) : null}

      {filteredCount === 0 ? (
        <div className="rounded-2xl border border-dashed border-border py-8 px-4 text-center">
          <p className="text-sm font-medium text-dark dark:text-white">{emptyTitle}</p>
          {emptyDescription ? (
            <p className="text-xs text-darklink mt-1">{emptyDescription}</p>
          ) : null}
          {emptyAction ? <div className="mt-4">{emptyAction}</div> : null}
        </div>
      ) : (
        <div className="overflow-x-auto -mx-1 px-1">
          <Table className="[&_th]:px-2 [&_td]:px-2">
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => {
                    const column = columns.find((item) => item.id === header.column.id);
                    const sortable = Boolean(
                      column && column.sortable !== false && column.sortValue,
                    );
                    return (
                      <TableHead
                        key={header.id}
                        aria-sort={ariaSort(sortable, sort, header.column.id)}
                        className={column?.align === "end" ? "text-right" : undefined}
                      >
                        {header.isPlaceholder ? null : (
                          <DataTableColumnHeader
                            columnId={header.column.id}
                            title={column?.header || String(header.column.id)}
                            sortable={sortable}
                            sort={sort}
                            align={column?.align}
                            onToggle={(columnId) =>
                              setSort((current) => nextSortState(current, columnId))
                            }
                          />
                        )}
                      </TableHead>
                    );
                  })}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {pageRows.map((row) => (
                <TableRow
                  key={row.id}
                  className={cn(
                    onRowClick && "cursor-pointer",
                    getRowClassName?.(row.original),
                  )}
                  tabIndex={onRowClick ? 0 : undefined}
                  onClick={onRowClick ? () => onRowClick(row.original) : undefined}
                  onKeyDown={
                    onRowClick
                      ? (event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(row.original);
                          }
                        }
                      : undefined
                  }
                >
                  {row.getAllCells().map((cell) => {
                    const column = columns.find((item) => item.id === cell.column.id);
                    return (
                      <TableCell
                        key={cell.id}
                        className={column?.align === "end" ? "text-right" : undefined}
                      >
                        <table.FlexRender cell={cell} />
                      </TableCell>
                    );
                  })}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {showPagination ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs tabular-nums text-darklink">
            {rangeStart}–{rangeEnd} of {filteredCount}
          </p>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-xl"
              disabled={pageIndex <= 0}
              onClick={() => table.previousPage()}
            >
              Previous
            </Button>
            <p className="text-xs tabular-nums text-darklink">
              Page {pageIndex + 1} of {totalPages}
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="rounded-xl"
              disabled={pageIndex + 1 >= totalPages}
              onClick={() => table.nextPage()}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
