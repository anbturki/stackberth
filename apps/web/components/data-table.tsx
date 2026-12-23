"use client";

import { ChevronDown, ChevronRight } from "lucide-react";
import { Fragment, type ReactNode, useState } from "react";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface ColumnDef<T> {
  /** Stable React key for the column. Also used as the column id when
   *  diagnosing layout issues in the DOM via `data-col=`. */
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Tailwind class applied to the cell `<td>`. */
  className?: string;
  /** Tailwind class applied to the header `<th>`. */
  headerClassName?: string;
}

export interface DataTableProps<T> {
  data: T[];
  columns: ColumnDef<T>[];
  getRowKey: (row: T) => string;
  /** "compact" packs more rows on screen (h-7 header, py-1 cells).
   *  Default matches the shadcn primitive padding (h-10 header, p-2). */
  density?: "compact" | "default";
  /** When supplied, each row is click-to-expand and renders this body
   *  in a full-width spanning row beneath. Mutually exclusive with
   *  selectedKey/onRowClick (the inline-expand and external-selection
   *  modes don't compose). */
  renderExpanded?: (row: T) => ReactNode;
  /** Render row with selected styling when its key matches. Used with
   *  onRowClick for a master-detail layout where the detail panel
   *  lives outside the table. */
  selectedKey?: string | null;
  /** Click handler fired when any row is clicked. Pair with selectedKey
   *  to drive an external sidebar; do not combine with renderExpanded. */
  onRowClick?: (row: T) => void;
  /** Rendered when `data` is empty. Caller-supplied so it matches the
   *  surrounding feature's empty-state styling. */
  empty?: ReactNode;
  /** Optional per-row class (e.g. row state coloring). */
  rowClassName?: (row: T) => string;
}

const DENSITY_CLASS: Record<"compact" | "default", string> = {
  // Tighter padding for log-like surfaces (events, deliveries). Targets
  // the shadcn primitives via `[&_th]` / `[&_td]` so callers do not have
  // to thread a density prop down to every cell.
  compact:
    "[&_thead_th]:h-7 [&_thead_th]:px-2 [&_tbody_td]:px-2 [&_tbody_td]:py-1",
  default: "",
};

/** Generic data-driven table over the shadcn `Table` primitives.
 *
 *  Use over the raw primitives when you have a tabular list with a
 *  fixed column shape; stay on the raw primitives when each row needs
 *  custom layout (e.g. the agents form column).
 */
export function DataTable<T>({
  data,
  columns,
  getRowKey,
  density = "default",
  renderExpanded,
  selectedKey,
  onRowClick,
  empty,
  rowClassName,
}: DataTableProps<T>) {
  const [openKeys, setOpenKeys] = useState<Set<string>>(new Set());

  if (data.length === 0) {
    return empty ?? null;
  }

  function toggle(key: string) {
    setOpenKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  const expandable = renderExpanded !== undefined;
  const selectable = onRowClick !== undefined && !expandable;
  const colCount = columns.length + (expandable ? 1 : 0);

  return (
    <div className={cn("rounded-md border", DENSITY_CLASS[density])}>
      <Table>
        <TableHeader>
          <TableRow>
            {expandable ? <TableHead className="w-6" /> : null}
            {columns.map((col) => (
              <TableHead
                key={col.key}
                data-col={col.key}
                className={col.headerClassName}
              >
                {col.header}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {data.map((row) => {
            const key = getRowKey(row);
            const isOpen = expandable && openKeys.has(key);
            const isSelected = selectable && selectedKey === key;
            return (
              <Fragment key={key}>
                <TableRow
                  className={cn(
                    (expandable || selectable) && "cursor-pointer",
                    isSelected && "bg-muted/60 hover:bg-muted/60",
                    rowClassName?.(row),
                  )}
                  onClick={
                    expandable
                      ? () => toggle(key)
                      : selectable
                        ? () => onRowClick(row)
                        : undefined
                  }
                  aria-expanded={expandable ? isOpen : undefined}
                  aria-selected={selectable ? isSelected : undefined}
                >
                  {expandable ? (
                    <TableCell className="w-6 text-muted-foreground">
                      {isOpen ? (
                        <ChevronDown className="size-3.5" />
                      ) : (
                        <ChevronRight className="size-3.5" />
                      )}
                    </TableCell>
                  ) : null}
                  {columns.map((col) => (
                    <TableCell
                      key={col.key}
                      data-col={col.key}
                      className={col.className}
                    >
                      {col.cell(row)}
                    </TableCell>
                  ))}
                </TableRow>
                {isOpen && renderExpanded ? (
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableCell colSpan={colCount} className="p-3 align-top">
                      {renderExpanded(row)}
                    </TableCell>
                  </TableRow>
                ) : null}
              </Fragment>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
