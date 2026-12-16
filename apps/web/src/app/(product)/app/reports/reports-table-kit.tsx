'use client';

import { useEffect, useId, useState, type ReactNode } from 'react';
import { Button } from '@myskolos/ui';

export const REPORT_TABLE_PAGE_SIZE = 15;

export function useReportPagination<T>(items: T[], pageSize = REPORT_TABLE_PAGE_SIZE) {
  const [page, setPage] = useState(1);
  const size = Math.max(1, pageSize);
  const total = items.length;
  const pageCount = Math.max(1, Math.ceil(total / size));
  const safePage = Math.min(page, pageCount);

  useEffect(() => {
    setPage(1);
  }, [total, size]);

  const slice = items.slice((safePage - 1) * size, safePage * size);
  return { slice, page: safePage, setPage, pageCount, total, size };
}

export function ReportTablePager({
  label,
  page,
  pageCount,
  total,
  size,
  onPage,
}: {
  label: string;
  page: number;
  pageCount: number;
  total: number;
  size: number;
  onPage: (next: number) => void;
}) {
  if (total <= size) return null;
  return (
    <nav className="ms-desk-pager" aria-label={`${label} pagination`}>
      <p className="ms-desk-pager-meta">
        {(page - 1) * size + 1}–{Math.min(page * size, total)} of {total}
      </p>
      <div className="ms-desk-pager-actions">
        <Button type="button" variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <span className="ms-desk-pager-page">
          Page {page} / {pageCount}
        </span>
        <Button
          type="button"
          variant="secondary"
          disabled={page >= pageCount}
          onClick={() => onPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}

export function PaginatedTable<T>({
  items,
  pageSize = REPORT_TABLE_PAGE_SIZE,
  label,
  empty,
  columns,
  rowKey,
  renderCells,
  tableClassName,
}: {
  items: T[];
  pageSize?: number;
  label: string;
  empty?: ReactNode;
  columns: ReactNode;
  rowKey: (item: T) => string;
  renderCells: (item: T) => ReactNode;
  tableClassName?: string;
}) {
  const { slice, page, setPage, pageCount, total, size } = useReportPagination(items, pageSize);
  if (items.length === 0) return empty ?? null;
  return (
    <>
      <div className={`ms-plat-table-wrap${tableClassName ? ` ${tableClassName}` : ''}`}>
        <table className="ms-plat-table">
          <thead>{columns}</thead>
          <tbody>
            {slice.map((item) => (
              <tr key={rowKey(item)}>{renderCells(item)}</tr>
            ))}
          </tbody>
        </table>
      </div>
      <ReportTablePager
        label={label}
        page={page}
        pageCount={pageCount}
        total={total}
        size={size}
        onPage={setPage}
      />
    </>
  );
}

export function CollapsibleReportSection({
  title,
  meta,
  actions,
  defaultOpen = true,
  count,
  children,
}: {
  title: string;
  meta?: ReactNode;
  actions?: ReactNode;
  defaultOpen?: boolean;
  count?: number;
  children: ReactNode;
}) {
  const panelId = useId();
  const [open, setOpen] = useState(defaultOpen);
  return (
    <section className={`ms-led-board ms-perf-collapse${open ? ' is-open' : ''}`}>
      <div className="ms-led-board-head ms-perf-collapse-head">
        <button
          type="button"
          className="ms-perf-collapse-toggle"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          <span className="ms-perf-collapse-chevron" aria-hidden="true" />
          <span className="ms-perf-collapse-titles">
            <h2>{title}</h2>
            {count != null ? <span className="ms-perf-collapse-count">{count} rows</span> : null}
          </span>
        </button>
        {actions ? <div className="ms-perf-collapse-actions">{actions}</div> : null}
      </div>
      {open ? (
        <div id={panelId} className="ms-perf-collapse-body">
          {meta ? <p className="ms-led-meta">{meta}</p> : null}
          {children}
        </div>
      ) : null}
    </section>
  );
}