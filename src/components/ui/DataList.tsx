import React from 'react';

export interface Column<T> {
  header: string;
  cell: (row: T) => React.ReactNode;
  right?: boolean;
  /** Shown on phones beside the first column. */
  phone?: boolean;
}

/** A table on wide screens and a plain list on phones, with the same actions on both. */
export function DataList<T extends { id: string }>({
  rows,
  columns,
  actions,
}: {
  rows: T[];
  columns: Column<T>[];
  actions?: (row: T) => React.ReactNode;
}) {
  const [first, ...rest] = columns;
  return (
    <>
      <ul className="md:hidden surface-card divide-y divide-[var(--border-subtle)]">
        {rows.map((row) => (
          <li key={row.id} className="p-4 text-sm">
            <div className="min-w-0">{first.cell(row)}</div>
            <div className="flex items-end justify-between gap-3 mt-2">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
                {rest
                  .filter((c) => c.phone)
                  .map((c) => (
                    <div key={c.header}>{c.cell(row)}</div>
                  ))}
              </div>
              {actions && <div className="flex shrink-0 -my-1.5 -mr-2">{actions(row)}</div>}
            </div>
          </li>
        ))}
      </ul>

      <div className="hidden md:block surface-card overflow-x-auto">
        <table className="data-table w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-[var(--border-subtle)]">
              {columns.map((c) => (
                <th key={c.header} className={c.right ? 'text-right' : ''}>
                  {c.header}
                </th>
              ))}
              {actions && (
                <th>
                  <span className="sr-only">Actions</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-subtle)]">
            {rows.map((row) => (
              <tr key={row.id} className="row-hover">
                {columns.map((c) => (
                  <td key={c.header} className={c.right ? 'text-right font-mono-num whitespace-nowrap' : ''}>
                    {c.cell(row)}
                  </td>
                ))}
                {actions && (
                  <td className="!py-1.5 text-right whitespace-nowrap">{actions(row)}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}
