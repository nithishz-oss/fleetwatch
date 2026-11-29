import type { Paged } from '@fleet/contracts';

export interface PageRequest {
  page: number;
  pageSize: number;
}

export const offsetFor = (request: PageRequest) => (request.page - 1) * request.pageSize;

/**
 * Total matching rows for a page read with `count(*) OVER () AS total`.
 * A page past the end has no rows to carry that count, so only then it is counted separately.
 */
export async function totalFor(rows: { total: number }[], request: PageRequest, countAll: () => Promise<number>): Promise<number> {
  if (rows.length > 0) return rows[0].total;
  return request.page > 1 ? countAll() : 0;
}

/** Wraps rows in the standard `{ data, page }` list shape. */
export function toPaged<T>(data: T[], totalItems: number, request: PageRequest): Paged<T> {
  return {
    data,
    page: {
      page: request.page,
      pageSize: request.pageSize,
      totalItems,
      totalPages: Math.max(1, Math.ceil(totalItems / request.pageSize)),
    },
  };
}
